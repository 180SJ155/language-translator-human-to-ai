/**
 * 原型生成核心（P3 worker 内调用）。
 *
 * 流程：
 *   1. 从 prototypes 表读取 pending 行（含 description/framework/projectContext）
 *   2. 调 getTextClient().chat()（非流式，要等完整 source）
 *   3. extractPrototypeSource 提取 HTML 源码
 *   4. 写回 source + status=ready；失败写 status=error + error 字段
 */

import {db} from "@/lib/db";
import {prototypes} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {getTextClient} from "@/lib/ai/providers";
import {
  buildPrototypeSystemPrompt,
  extractPrototypeSource,
} from "@/lib/ai/prototype-prompt";
import {buildChatContext, renderChatContext} from "@/lib/chat/context";
import {trackAiUsage} from "@/lib/kpi/track";

const MAX_SOURCE_BYTES = 200 * 1024; // 200KB 上限

export async function runPrototypeGeneration(prototypeId: string): Promise<void> {
  const [proto] = await db
    .select()
    .from(prototypes)
    .where(eq(prototypes.id, prototypeId))
    .limit(1);
  if (!proto) {
    console.warn(`[prototype] id=${prototypeId} not found`);
    return;
  }

  await db
    .update(prototypes)
    .set({status: "generating", updatedAt: new Date()})
    .where(eq(prototypes.id, prototypeId));

  try {
    let projectContext = "";
    if (proto.projectId) {
      const ctx = await buildChatContext({
        projectId: proto.projectId,
        query: proto.description || proto.title,
      });
      projectContext = renderChatContext(ctx.sections);
    }

    const systemPrompt = buildPrototypeSystemPrompt({
      description: proto.description || proto.title,
      framework: proto.framework,
      projectContext: projectContext || undefined,
    });

    const {client, model} = getTextClient();
    const completion = await client.chat.completions.create({
      model,
      messages: [
        {role: "system", content: systemPrompt},
        {
          role: "user",
          content: `请生成原型：${proto.description || proto.title}`,
        },
      ],
      temperature: 0.6,
      max_tokens: 8000,
    });

    const raw = completion.choices[0]?.message?.content || "";
    const source = extractPrototypeSource(raw);

    if (!source || source.length < 100) {
      throw new Error("AI 返回内容过短或不含 HTML 结构");
    }
    if (source.length > MAX_SOURCE_BYTES) {
      throw new Error(
        `生成的源码超过 200KB 上限（${Math.round(source.length / 1024)}KB）`,
      );
    }

    await db
      .update(prototypes)
      .set({
        source,
        status: "ready",
        error: null,
        updatedAt: new Date(),
      })
      .where(eq(prototypes.id, prototypeId));

    await trackAiUsage({
      kind: "prototype",
      userId: proto.creatorId || undefined,
      projectId: proto.projectId || undefined,
      sessionId: proto.sessionId || undefined,
      tokensIn: completion.usage?.prompt_tokens ?? 0,
      tokensOut: completion.usage?.completion_tokens ?? 0,
      modelProvider: process.env.TEXT_AI_PROVIDER,
      success: true,
      metadata: {
        framework: proto.framework,
        sourceChars: source.length,
      },
    });

    console.log(
      `[prototype] id=${prototypeId} ready (${source.length} chars)`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[prototype] id=${prototypeId} failed:`, message);
    await db
      .update(prototypes)
      .set({status: "error", error: message, updatedAt: new Date()})
      .where(eq(prototypes.id, prototypeId));
    await trackAiUsage({
      kind: "prototype",
      userId: proto.creatorId || undefined,
      projectId: proto.projectId || undefined,
      sessionId: proto.sessionId || undefined,
      modelProvider: process.env.TEXT_AI_PROVIDER,
      success: false,
      error: message,
    });
  }
}
