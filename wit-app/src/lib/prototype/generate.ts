/**
 * 原型生成 / 修订核心（worker 内调用）。
 *
 * 流程：
 *   - runPrototypeGeneration: 从 prototypes 表读取 pending 行 → 调 AI → 写回 source + 一条 initial version
 *   - runPrototypeRevision:   读取当前 source 作为 existingSource → 调 AI 套用户指令 → 写回 source + 一条 revise version
 */

import {db} from "@/lib/db";
import {prototypes, prototypeVersions} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {getTextClient} from "@/lib/ai/providers";
import {
  buildPrototypeSystemPrompt,
  extractPrototypeSource,
  type SelectedElement,
} from "@/lib/ai/prototype-prompt";
import {buildChatContext, renderChatContext} from "@/lib/chat/context";
import {trackAiUsage} from "@/lib/kpi/track";

const MAX_SOURCE_BYTES = 200 * 1024; // 200KB 上限

async function buildProjectContext(
  projectId: string | null,
  query: string,
): Promise<string> {
  if (!projectId) {
    console.log("[prototype] no project bound, skipping project context");
    return "";
  }
  try {
    const ctx = await buildChatContext({projectId, query});
    const rendered = renderChatContext(ctx.sections);
    console.log(
      `[prototype] project context: ${ctx.sections.length} sections, ${rendered.length} chars (sections: ${ctx.sections.map((s) => s.title).join(", ") || "none"})`,
    );
    return rendered;
  } catch (err) {
    // 知识库/embedding 失败不应该阻断原型生成
    console.warn(
      "[prototype] buildProjectContext failed, proceeding without project context:",
      err instanceof Error ? err.message : String(err),
    );
    return "";
  }
}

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
    .set({status: "generating", error: null, updatedAt: new Date()})
    .where(eq(prototypes.id, prototypeId));

  try {
    const projectContext = await buildProjectContext(
      proto.projectId || null,
      proto.description || proto.title,
    );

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

    const version = proto.version || 1;
    await db
      .update(prototypes)
      .set({
        source,
        status: "ready",
        error: null,
        version,
        updatedAt: new Date(),
      })
      .where(eq(prototypes.id, prototypeId));

    // 写一条 initial 快照（如果还没有）
    await db
      .insert(prototypeVersions)
      .values({
        prototypeId,
        source,
        version,
        changeType: "initial",
        createdBy: proto.creatorId || null,
      })
      .onConflictDoNothing();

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
        mode: "generate",
      },
    });

    console.log(
      `[prototype] id=${prototypeId} ready (${source.length} chars, v${version})`,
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
      metadata: {mode: "generate"},
    });
  }
}

export async function runPrototypeRevision(
  prototypeId: string,
  instruction: string,
  selectedElement: SelectedElement | null,
): Promise<void> {
  const [proto] = await db
    .select()
    .from(prototypes)
    .where(eq(prototypes.id, prototypeId))
    .limit(1);
  if (!proto) {
    console.warn(`[prototype-revise] id=${prototypeId} not found`);
    return;
  }

  const prevVersion = proto.version || 1;
  const existingSource = proto.source || "";

  await db
    .update(prototypes)
    .set({status: "generating", error: null, updatedAt: new Date()})
    .where(eq(prototypes.id, prototypeId));

  try {
    const projectContext = await buildProjectContext(
      proto.projectId || null,
      instruction,
    );

    const systemPrompt = buildPrototypeSystemPrompt({
      description: proto.description || proto.title,
      framework: proto.framework,
      projectContext: projectContext || undefined,
      existingSource,
      instruction,
      selectedElement,
    });

    const {client, model} = getTextClient();
    const completion = await client.chat.completions.create({
      model,
      messages: [
        {role: "system", content: systemPrompt},
        {role: "user", content: instruction},
      ],
      temperature: 0.4,
      max_tokens: 8000,
    });

    const raw = completion.choices[0]?.message?.content || "";
    const source = extractPrototypeSource(raw);

    if (!source || source.length < 100) {
      throw new Error("AI 返回内容过短或不含 HTML 结构");
    }
    if (source.length > MAX_SOURCE_BYTES) {
      throw new Error(
        `修改后的源码超过 200KB 上限（${Math.round(source.length / 1024)}KB）`,
      );
    }

    const newVersion = prevVersion + 1;

    await db.transaction(async (tx) => {
      await tx
        .update(prototypes)
        .set({
          source,
          status: "ready",
          error: null,
          version: newVersion,
          updatedAt: new Date(),
        })
        .where(eq(prototypes.id, prototypeId));

      await tx.insert(prototypeVersions).values({
        prototypeId,
        source,
        version: newVersion,
        instruction,
        selectedElement: selectedElement ?? null,
        changeType: "revise",
        createdBy: proto.creatorId || null,
      });
    });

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
        mode: "revise",
        instructionChars: instruction.length,
        hasSelectedElement: !!selectedElement,
        prevVersion,
      },
    });

    console.log(
      `[prototype-revise] id=${prototypeId} v${prevVersion}→v${newVersion} (${source.length} chars)`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[prototype-revise] id=${prototypeId} failed:`, message);
    await db
      .update(prototypes)
      .set({status: "ready", error: message, updatedAt: new Date()})
      .where(eq(prototypes.id, prototypeId));
    await trackAiUsage({
      kind: "prototype",
      userId: proto.creatorId || undefined,
      projectId: proto.projectId || undefined,
      sessionId: proto.sessionId || undefined,
      modelProvider: process.env.TEXT_AI_PROVIDER,
      success: false,
      error: message,
      metadata: {
        mode: "revise",
        instructionChars: instruction.length,
        hasSelectedElement: !!selectedElement,
        prevVersion,
      },
    });
  }
}
