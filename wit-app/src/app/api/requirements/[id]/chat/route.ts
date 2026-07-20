import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  requirements,
  conversations,
  requirementAttachments,
} from "@/lib/db/schema";
import {eq, asc, inArray} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {clarifyPrompt} from "@/lib/ai/prompts";
import {buildRequirementContext} from "@/lib/requirements/context";
import {
  normalizeQuestions,
  type ClarifyCategory,
  type ClarifyOption,
} from "@/lib/analysis/run-analysis";

// GET /api/requirements/[id]/chat — fetch existing conversation history
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const history = await db
    .select()
    .from(conversations)
    .where(eq(conversations.requirementId, id))
    .orderBy(asc(conversations.createdAt));

  const nonSystem = history.filter((m) => m.role !== "system");

  if (nonSystem.length === 0) {
    return NextResponse.json({
      requirementTitle: requirement.title,
      requirementStatus: requirement.status,
      canConfirm: false,
      messages: [],
    });
  }

  // Find last assistant message to determine canConfirm
  const lastAssistant = [...nonSystem]
    .reverse()
    .find((m) => m.role === "assistant");
  const lastMeta = lastAssistant?.metadata as Record<string, unknown> | null;
  const alreadyDone = ["confirmed", "compiled"].includes(requirement.status);
  const canConfirm = lastMeta?.hasAmbiguity === false && !alreadyDone;

  const messages = nonSystem.map((m) => {
    const meta = m.metadata as Record<string, unknown> | null;
    const isLastAI = m.role === "assistant" && m.id === lastAssistant?.id;

    type MsgType = {
      role: "user" | "assistant";
      content: string;
      thinkingStatus?: string;
      clarifyQuestions?: {
        id: number;
        text: string;
        category: ClarifyCategory;
        options?: ClarifyOption[];
        allowOther?: boolean;
      }[];
      confirmAction?: boolean;
    };

    const msg: MsgType = {
      role: m.role as "user" | "assistant",
      content: (meta?.businessLogic as string) || m.content,
    };

    if (m.role === "assistant") {
      msg.thinkingStatus = "AI 分析完成";
      if (meta?.hasAmbiguity) {
        const normalized = normalizeQuestions(meta?.questions);
        msg.clarifyQuestions = normalized.map((q, i) => ({
          id: i + 1,
          text: q.text,
          category: q.category,
          ...(q.options ? {options: q.options} : {}),
          ...(typeof q.allowOther === "boolean"
            ? {allowOther: q.allowOther}
            : {}),
        }));
      }
      if (isLastAI && canConfirm) {
        msg.confirmAction = true;
      }
    }

    return msg;
  });

  return NextResponse.json({
    requirementTitle: requirement.title,
    requirementStatus: requirement.status,
    canConfirm,
    messages,
  });
}

// POST /api/requirements/[id]/chat — user replies during clarification
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {message, attachmentIds} = body as {
    message: string;
    attachmentIds?: string[];
  };

  if (!message || typeof message !== "string") {
    return NextResponse.json({error: "message is required"}, {status: 400});
  }

  // Fetch the requirement
  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  // If the user attached files, build a vision context block
  let visionBlock = "";
  if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
    const rows = await db
      .select()
      .from(requirementAttachments)
      .where(inArray(requirementAttachments.id, attachmentIds));

    const parts: string[] = ["[用户本轮附件的 AI 视觉解析结果]"];
    rows.forEach((a, idx) => {
      const label = a.filePath.split("/").pop() ?? `附件${idx + 1}`;
      const vision = a.visionAnalysis as Record<string, unknown> | null;
      if (vision?.description) {
        parts.push(`- ${label}：${vision.description as string}`);
      } else {
        parts.push(`- ${label}：（图片解析结果不可用）`);
      }
    });
    visionBlock = parts.join("\n");
  }

  // Save user message (with vision context appended for AI, display shows original)
  const userContentForAI = visionBlock
    ? `${message}\n\n${visionBlock}`
    : message;

  await db.insert(conversations).values({
    requirementId: id,
    role: "user",
    content: message,
    // 存 attachmentIds 供追溯；存 visionSummary 供后续轮次历史还原（避免附件信息丢失）
    metadata:
      attachmentIds?.length || visionBlock
        ? {attachmentIds, visionSummary: visionBlock || undefined}
        : undefined,
  });

  // Build conversation history for prompt.
  // 关键修复：assistant 历史使用结构化的 metadata.businessLogic（而非存储的原始 JSON 字符串），
  // user 历史附带其附件的视觉解析摘要，保证多轮对话中 AI 读到的是干净、完整的上下文。
  const history = await db
    .select()
    .from(conversations)
    .where(eq(conversations.requirementId, id))
    .orderBy(asc(conversations.createdAt));

  const conversationHistory = history
    .filter((m) => m.role !== "system")
    .map((m) => {
      const meta = m.metadata as Record<string, unknown> | null;
      if (m.role === "assistant") {
        const bl = (meta?.businessLogic as string) || m.content;
        return `[AI]: ${bl}`;
      }
      const vs = meta?.visionSummary as string | undefined;
      return `[用户]: ${m.content}${vs ? `\n${vs}` : ""}`;
    })
    .join("\n\n");

  // 统一上下文：源码语义检索 + 知识库 + 结构化分析报告
  const ctx = await buildRequirementContext({
    projectId: requirement.projectId,
    query: `${requirement.title}\n${message}`,
  });

  // Call AI
  const systemPrompt = clarifyPrompt(conversationHistory, ctx.promptContext);
  let aiResponse: string;
  try {
    aiResponse = await chat([
      {role: "system", content: systemPrompt},
      {role: "user", content: userContentForAI},
    ]);
  } catch (err) {
    console.error("[chat] AI call failed:", err);
    return NextResponse.json(
      {error: "AI service error", detail: String(err)},
      {status: 502},
    );
  }

  // Parse response
  let parsed: {
    businessLogic?: string;
    hasAmbiguity?: boolean;
    questions?: unknown;
    content?: string;
  };

  try {
    const jsonMatch =
      aiResponse.match(/```json\s*([\s\S]*?)\s*```/) ||
      aiResponse.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[1] || jsonMatch[0] : aiResponse);
  } catch {
    parsed = {content: aiResponse, hasAmbiguity: false, questions: []};
  }

  const normalizedQuestions = normalizeQuestions(parsed.questions);

  // Save AI response
  await db.insert(conversations).values({
    requirementId: id,
    role: "assistant",
    content: aiResponse,
    metadata: {...parsed, questions: normalizedQuestions},
  });

  // Update status
  if (!parsed.hasAmbiguity) {
    await db
      .update(requirements)
      .set({status: "confirmed", updatedAt: new Date()})
      .where(eq(requirements.id, id));
  }

  return NextResponse.json({
    businessLogic: parsed.businessLogic,
    hasAmbiguity: parsed.hasAmbiguity ?? false,
    questions: normalizedQuestions,
    content: parsed.content,
  });
}
