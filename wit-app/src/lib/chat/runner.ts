/**
 * 通用聊天运行时（P0+P1）。
 *
 * 流程：
 *   1. 写 user 消息（caller 已在 API 层持久化）
 *   2. 拉历史（按 token 软上限裁剪）
 *   3. buildChatContext → 拼 system prompt
 *   4. 解析 session.metadata.skillIds：
 *      - 空数组 → 纯流式 chat
 *      - 非空   → ReAct 循环（tool_calls → skill.execute → 继续）
 *   5. token 增量 yield 给 SSE 层
 *   6. 写 assistant 消息（content + tokens）
 *   7. 更新 session.last_message_at + 首条自动 title
 *
 * ReAct 循环直接搬自 src/lib/repo/agent.ts:254-424 的结构（流式 + tool_call 累积），
 * TOOLS 替换为 listActiveSkills 解析出的列表，executeTool 替换为 skill.execute。
 */

import OpenAI from "openai";
import {db} from "@/lib/db";
import {
  chatSessions,
  chatMessages,
  agents,
  projectSkills,
  projectMcps,
  mcps,
} from "@/lib/db/schema";
import {and, asc, eq, lte, desc, not, inArray} from "drizzle-orm";
import {getTextClient} from "@/lib/ai/providers";
import {buildChatContext, renderChatContext} from "./context";
import {listActiveSkills} from "@/lib/skills/registry";
import type {BaseSkill, SkillContext} from "@/lib/skills/base";
import {trackAiUsage} from "@/lib/kpi/track";

const SYSTEM_PROMPT_BASE = `你是 WIT 的通用 AI 助手。基于当前绑定的项目基因（技术栈 / 代码 / 知识库 / 结构化认知）回答问题。

## 回答原则
1. **溯源**：引用项目代码或知识库时，标注来源（文件路径、模块名）
2. **不臆造**：对项目里不存在的接口/表名/组件，明确说明"未在项目中找到"
3. **简洁**：直接给出答案，必要时附简短示例
4. **持续上下文**：可参考本轮对话历史`;

const REACT_SUFFIX = `

## 工具使用原则
1. 能从对话上下文与项目基因中直接回答的，**不要**调工具
2. 需要联网信息或项目外知识时调 \`web_search\`
3. 用户问到项目业务规则或历史决策时调 \`knowledge_search\`
4. 用户问到项目代码"在哪实现"或"如何实现"时调 \`code_search\`
5. 每轮最多 3-4 次工具调用，找到答案立即收敛
6. 引用工具结果时必须用工具返回的文件路径 / URL 等溯源信息，禁止臆造`;

/** 历史消息的 token 软上限（约 8000 token，给 system + 响应留余量） */
const HISTORY_TOKEN_BUDGET = 8000;
/** ReAct 循环最大轮数 */
const MAX_TOOL_ROUNDS = 8;

export type ChatEvent =
  | {type: "token"; content: string}
  | {type: "tool_call"; toolName: string; toolInput: string}
  | {type: "tool_result"; toolName: string; preview: string}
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

async function loadHistory(sessionId: string) {
  const all = await db
    .select({
      role: chatMessages.role,
      content: chatMessages.content,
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

  const picked: typeof all = [];
  let budget = HISTORY_TOKEN_BUDGET;
  for (let i = all.length - 1; i >= 0; i--) {
    const m = all[i];
    const t = approxTokens(m.content || "");
    if (budget - t < 0 && picked.length > 0) break;
    budget -= t;
    picked.unshift(m);
    if (picked.length >= 50) break;
  }

  return picked.map((m) => {
    if (m.role === "tool") {
      return {role: "assistant" as const, content: m.content};
    }
    return {
      role: m.role as "user" | "assistant",
      content: m.content,
    };
  });
}

function buildToolDefs(skills: BaseSkill[]): OpenAI.Chat.Completions.ChatCompletionTool[] {
  return skills.map((s) => ({
    type: "function" as const,
    function: {
      name: s.name,
      description: s.description,
      parameters: s.parameters as Record<string, unknown>,
    },
  }));
}

async function executeSkill(
  skill: BaseSkill,
  rawArgs: string,
  ctx: SkillContext,
): Promise<string> {
  let args: Record<string, string | number | boolean> = {};
  try {
    args = JSON.parse(rawArgs || "{}") as Record<string, string | number | boolean>;
  } catch {
    args = {};
  }
  try {
    return await skill.execute(args, ctx);
  } catch (err) {
    return `工具执行错误: ${err instanceof Error ? err.message : String(err)}`;
  }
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

  const ctx = await buildChatContext({
    projectId: session.projectId || undefined,
    query: lastUser.content,
  });
  const ctxText = renderChatContext(ctx.sections);

  // 解析 agent（绑定时优先于 session.metadata.skillIds）
  let agentSystemPrompt: string | null = null;
  let agentSkillIds: string[] | null = null;
  let agentMaxToolRounds = MAX_TOOL_ROUNDS;
  if (session.agentId) {
    const [agent] = await db
      .select()
      .from(agents)
      .where(eq(agents.id, session.agentId))
      .limit(1);
    if (agent) {
      agentSystemPrompt = agent.systemPrompt || null;
      agentSkillIds = Array.isArray((agent.skillIds as unknown) as string[])
        ? ((agent.skillIds as unknown) as string[])
        : null;
      if (typeof agent.maxToolRounds === "number" && agent.maxToolRounds > 0) {
        agentMaxToolRounds = agent.maxToolRounds;
      }
    }
  }

  // P4: 加载项目挂载的 skill 与 MCP 桥接 skill
  const projectSkillIds: string[] = [];
  if (session.projectId) {
    const rows = await db
      .select({skillId: projectSkills.skillId})
      .from(projectSkills)
      .where(eq(projectSkills.projectId, session.projectId));
    projectSkillIds.push(...rows.map((r) => r.skillId));

    // 把项目挂载的 MCP server 的 tool 注册为 skill
    const mcpLinks = await db
      .select({mcpId: projectMcps.mcpId})
      .from(projectMcps)
      .where(eq(projectMcps.projectId, session.projectId));
    if (mcpLinks.length > 0) {
      const mcpRows = await db
        .select()
        .from(mcps)
        .where(
          and(
            inArray(
              mcps.id,
              mcpLinks.map((l) => l.mcpId),
            ),
            eq(mcps.isEnabled, true),
          ),
        );
      const {registerMcpSkills} = await import("@/lib/mcp/manager");
      for (const mcp of mcpRows) {
        try {
          const registered = await registerMcpSkills(mcp);
          projectSkillIds.push(...registered.map((s) => s.name));
        } catch (err) {
          console.warn(
            `[runner] MCP ${mcp.name} 注册失败:`,
            err instanceof Error ? err.message : err,
          );
        }
      }
    }
  }

  // 合并：agent.skillIds > session.metadata.skillIds > project_skill_ids
  const fallbackMeta = (session.metadata as {skillIds?: string[]} | null) ?? null;
  const baseIds = agentSkillIds ?? fallbackMeta?.skillIds ?? [];
  const mergedSkillIds = Array.from(new Set([...baseIds, ...projectSkillIds]));

  const activeSkills = listActiveSkills({skillIds: mergedSkillIds});
  const useReAct = activeSkills.length > 0;

  const baseSystem = agentSystemPrompt || SYSTEM_PROMPT_BASE;
  const systemPrompt = useReAct
    ? `${baseSystem}${REACT_SUFFIX}${ctxText ? `\n\n${ctxText}` : ""}`
    : `${baseSystem}${ctxText ? `\n\n${ctxText}` : ""}`;

  // 加载历史（剔除本轮要发的 user 消息）
  const history = await loadHistory(session.id);
  const trimmedHistory = history.filter(
    (h) => !(h.content === lastUser.content && h.role === "user"),
  );

  const {client, model} = getTextClient();

  const baseMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    {role: "system", content: systemPrompt},
    ...trimmedHistory,
    {role: "user", content: lastUser.content},
  ];

  const skillCtx: SkillContext = {
    projectId: session.projectId || null,
    sessionId: session.id,
    userId: opts.userId,
  };

  let assistantContent = "";
  let tokensIn = 0;
  let tokensOut = 0;
  const toolCallEvents: Array<{name: string; input: string; preview: string}> = [];

  try {
    if (useReAct) {
      // ReAct 循环
      const messages = [...baseMessages];
      const tools = buildToolDefs(activeSkills);
      const skillByName = new Map(activeSkills.map((s) => [s.name, s]));

      outer: for (let round = 0; round < agentMaxToolRounds; round++) {
        const stream = await client.chat.completions.create({
          model,
          messages,
          tools,
          tool_choice: "auto",
          stream: true,
          stream_options: {include_usage: true},
        });

        let finishReason: string | null = null;
        const toolAccum = new Map<
          number,
          {id: string; name: string; arguments: string}
        >();

        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta;
          const reason = chunk.choices[0]?.finish_reason;
          if (reason) finishReason = reason;
          if (delta?.content) {
            assistantContent += delta.content;
            tokensOut += approxTokens(delta.content);
            yield {type: "token", content: delta.content};
          }
          if (delta?.tool_calls) {
            for (const tc of delta.tool_calls) {
              const idx = tc.index;
              if (!toolAccum.has(idx)) {
                toolAccum.set(idx, {id: "", name: "", arguments: ""});
              }
              const acc = toolAccum.get(idx)!;
              if (tc.id) acc.id = tc.id;
              if (tc.function?.name) acc.name = tc.function.name;
              if (tc.function?.arguments) acc.arguments += tc.function.arguments;
            }
          }
          const usage = (chunk as unknown as {usage?: {prompt_tokens?: number; completion_tokens?: number}}).usage;
          if (usage) {
            tokensIn = usage.prompt_tokens ?? tokensIn;
            tokensOut = usage.completion_tokens ?? tokensOut;
          }
        }

        if (finishReason === "tool_calls" && toolAccum.size > 0) {
          const calls = Array.from(toolAccum.entries())
            .sort(([a], [b]) => a - b)
            .map(([, tc]) => ({
              id: tc.id,
              type: "function" as const,
              function: {name: tc.name, arguments: tc.arguments},
            }));
          messages.push({role: "assistant", content: null, tool_calls: calls});

          for (const tc of calls) {
            yield {type: "tool_call", toolName: tc.function.name, toolInput: tc.function.arguments};
            const skill = skillByName.get(tc.function.name);
            const result = skill
              ? await executeSkill(skill, tc.function.arguments, skillCtx)
              : `未知工具: ${tc.function.name}`;
            const preview = result.slice(0, 200);
            toolCallEvents.push({name: tc.function.name, input: tc.function.arguments, preview});
            yield {type: "tool_result", toolName: tc.function.name, preview};
            messages.push({
              role: "tool",
              tool_call_id: tc.id,
              content: result,
            });
          }
          // 继续下一轮
          continue;
        }
        // 没有 tool_calls，说明模型已给出最终答案，结束
        break outer;
      }
    } else {
      // 纯流式 chat
      const stream = await client.chat.completions.create({
        model,
        messages: baseMessages,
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
        const usage = (chunk as unknown as {usage?: {prompt_tokens?: number; completion_tokens?: number}}).usage;
        if (usage) {
          tokensIn = usage.prompt_tokens ?? tokensIn;
          tokensOut = usage.completion_tokens ?? tokensOut;
        }
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.insert(chatMessages).values({
      sessionId: session.id,
      role: "assistant",
      content: assistantContent || "",
      tokensIn,
      tokensOut,
      error: message,
      toolCalls: toolCallEvents.length > 0 ? toolCallEvents : null,
    });
    await touchSession(session.id);
    await trackAiUsage({
      kind: "chat_message",
      userId: opts.userId,
      projectId: session.projectId || undefined,
      sessionId: session.id,
      tokensIn,
      tokensOut,
      modelProvider: process.env.TEXT_AI_PROVIDER,
      agentId: session.agentId || undefined,
      success: false,
      error: message,
    });
    yield {type: "error", message};
    return;
  }

  const [inserted] = await db
    .insert(chatMessages)
    .values({
      sessionId: session.id,
      role: "assistant",
      content: assistantContent,
      tokensIn,
      tokensOut,
      toolCalls: toolCallEvents.length > 0 ? toolCallEvents : null,
    })
    .returning({id: chatMessages.id});

  await touchSession(session.id);

  await trackAiUsage({
    kind: "chat_message",
    userId: opts.userId,
    projectId: session.projectId || undefined,
    sessionId: session.id,
    tokensIn,
    tokensOut,
    modelProvider: process.env.TEXT_AI_PROVIDER,
    agentId: session.agentId || undefined,
    success: true,
    metadata:
      toolCallEvents.length > 0
        ? {toolCalls: toolCallEvents.length}
        : undefined,
  });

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
