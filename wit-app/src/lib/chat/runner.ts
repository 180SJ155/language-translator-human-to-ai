/**
 * 通用聊天运行时（P0）。
 *
 * 流程：
 *   1. 写 user 消息（caller 已在 API 层持久化）
 *   2. 拉历史（按 token 软上限裁剪）
 *   3. buildChatContext → 拼 system prompt
 *   4. getTextClient().chat.completions.create({stream:true})
 *   5. token 增量 yield 给 SSE 层
 *   6. 写 assistant 消息（content + tokens）
 *   7. 更新 session.last_message_at + 首条自动 title
 *
 * P1 起，当 session.metadata.skillIds 非空时改为 ReAct 循环（见 src/lib/repo/agent.ts:254-424）。
 */

import OpenAI from "openai";
import {db} from "@/lib/db";
import {chatSessions, chatMessages} from "@/lib/db/schema";
import {and, asc, eq, lte, desc, not} from "drizzle-orm";
import {getTextClient} from "@/lib/ai/providers";
import {buildChatContext, renderChatContext} from "./context";

const SYSTEM_PROMPT_BASE = `你是 WIT 的通用 AI 助手。基于当前绑定的项目基因（技术栈 / 代码 / 知识库 / 结构化认知）回答问题。

## 回答原则
1. **溯源**：引用项目代码或知识库时，标注来源（文件路径、模块名）
2. **不臆造**：对项目里不存在的接口/表名/组件，明确说明"未在项目中找到"
3. **简洁**：直接给出答案，必要时附简短示例
4. **持续上下文**：可参考本轮对话历史`;

/** 历史消息的 token 软上限（约 8000 token，给 system + 响应留余量） */
const HISTORY_TOKEN_BUDGET = 8000;

export type ChatEvent =
  | {type: "token"; content: string}
  | {type: "usage"; tokensIn: number; tokensOut: number}
  | {type: "done"; messageId: string}
  | {type: "error"; message: string};

export interface RunChatOptions {
  sessionId: string;
  /** 当前用户 ID（鉴权用） */
  userId: string;
}

/**
 * 粗略估算一段文本的 token 数（中文 1 字≈1.5 token，英文按 4 字符≈1 token 折中）。
 * 用于历史裁剪与数据库统计；不追求精确。
 */
export function approxTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    if (/[一-鿿぀-ヿ]/.test(ch)) cjk++;
    else other++;
  }
  return Math.ceil(cjk * 1.5 + other / 4);
}

/**
 * 拉历史消息，从最早开始累计直到达到 token 软上限；返回 OpenAI messages 数组。
 */
async function loadHistory(sessionId: string) {
  const all = await db
    .select({
      role: chatMessages.role,
      content: chatMessages.content,
      toolCalls: chatMessages.toolCalls,
    })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.sessionId, sessionId),
        // 跳过出错的 assistant 占位与 system 注入
        not(eq(chatMessages.role, "system")),
      ),
    )
    .orderBy(asc(chatMessages.createdAt));

  // 倒序累计裁剪：保留最近 N 条以满足 token 预算
  const picked: typeof all = [];
  let budget = HISTORY_TOKEN_BUDGET;
  for (let i = all.length - 1; i >= 0; i--) {
    const m = all[i];
    const t = approxTokens(m.content || "");
    if (budget - t < 0 && picked.length > 0) break;
    budget -= t;
    picked.unshift(m);
    if (picked.length >= 50) break; // 单纯消息条数硬上限
  }

  return picked.map((m) => {
    if (m.role === "tool") {
      // 工具结果作为 assistant 文本回放（P0 不暴露 tool 链）
      return {
        role: "assistant" as const,
        content: m.content,
      };
    }
    return {
      role: m.role as "user" | "assistant",
      content: m.content,
    };
  });
}

export async function* runChat(opts: RunChatOptions): AsyncGenerator<ChatEvent> {
  const [session] = await db
    .select()
    .from(chatSessions)
    .where(
      and(eq(chatSessions.id, opts.sessionId), eq(chatSessions.userId, opts.userId)),
    );

  if (!session) {
    yield {type: "error", message: "session not found"};
    return;
  }

  // 最近一条 user 消息作为检索 query
  const [lastUser] = await db
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.sessionId, session.id),
        eq(chatMessages.role, "user"),
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(1);

  if (!lastUser) {
    yield {type: "error", message: "no user message to respond to"};
    return;
  }

  // 拼 system prompt（项目基因 + 反幻觉约束）
  const ctx = await buildChatContext({
    projectId: session.projectId || undefined,
    query: lastUser.content,
  });
  const ctxText = renderChatContext(ctx.sections);
  const systemPrompt = ctxText
    ? `${SYSTEM_PROMPT_BASE}\n\n${ctxText}`
    : SYSTEM_PROMPT_BASE;

  // 加载历史（已排除本轮要发的 user 消息）
  const history = await loadHistory(session.id);
  // loadHistory 不排除最后一条 user，需要手动剔除
  const trimmedHistory = history.filter(
    (h) => !(`${(h as {content?: string}).content}` === lastUser.content && h.role === "user"),
  );

  const {client, model} = getTextClient();

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    {role: "system", content: systemPrompt},
    ...trimmedHistory,
    {role: "user", content: lastUser.content},
  ];

  let assistantContent = "";
  let tokensIn = 0;
  let tokensOut = 0;

  try {
    const stream = await client.chat.completions.create({
      model,
      messages,
      stream: true,
      stream_options: {include_usage: true},
    });

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      if (delta?.content) {
        assistantContent += delta.content;
        tokensOut += approxTokens(delta.content);
        yield {type: "token", content: delta.content};
      }
      // usage chunk 通常是最后一个单独 chunk
      const usage = (chunk as unknown as {usage?: {prompt_tokens?: number; completion_tokens?: number}}).usage;
      if (usage) {
        tokensIn = usage.prompt_tokens ?? tokensIn;
        tokensOut = usage.completion_tokens ?? tokensOut;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // 把错误也写入消息表，便于追溯
    await db.insert(chatMessages).values({
      sessionId: session.id,
      role: "assistant",
      content: assistantContent || "",
      tokensIn,
      tokensOut,
      error: message,
    });
    await touchSession(session.id);
    yield {type: "error", message};
    return;
  }

  // 持久化 assistant 消息
  const [inserted] = await db
    .insert(chatMessages)
    .values({
      sessionId: session.id,
      role: "assistant",
      content: assistantContent,
      tokensIn,
      tokensOut,
    })
    .returning({id: chatMessages.id});

  await touchSession(session.id);

  // 第一轮自动生成会话标题
  if (session.title === "新对话" || !session.title) {
    const title = lastUser.content.slice(0, 30).trim() || "新对话";
    await db
      .update(chatSessions)
      .set({title})
      .where(eq(chatSessions.id, session.id));
  }

  yield {
    type: "usage",
    tokensIn: tokensIn || approxTokens(systemPrompt + lastUser.content),
    tokensOut: tokensOut || approxTokens(assistantContent),
  };
  yield {type: "done", messageId: inserted?.id || ""};
}

async function touchSession(sessionId: string) {
  await db
    .update(chatSessions)
    .set({lastMessageAt: new Date(), updatedAt: new Date()})
    .where(eq(chatSessions.id, sessionId));
}

// 暴露给 stop API：删除最后一条 user 消息（中断后保持会话干净）
export async function cancelLastUserMessage(sessionId: string) {
  const [lastUser] = await db
    .select()
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.sessionId, sessionId),
        eq(chatMessages.role, "user"),
      ),
    )
    .orderBy(desc(chatMessages.createdAt))
    .limit(1);

  if (lastUser) {
    await db.delete(chatMessages).where(lte(chatMessages.id, lastUser.id));
  }
}
