import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  requirements,
  conversations,
  requirementAttachments,
  projects,
  projectAnalyses,
} from "@/lib/db/schema";
import {eq, asc, desc, and, inArray} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {clarifyPrompt} from "@/lib/ai/prompts";
import type {PromptProjectContext} from "@/lib/ai/prompts";
import {retrieveCodeContext} from "@/lib/repo/code-context";
import {searchKnowledge} from "@/lib/knowledge/retriever";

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
      clarifyQuestions?: {id: number; text: string}[];
      confirmAction?: boolean;
    };

    const msg: MsgType = {
      role: m.role as "user" | "assistant",
      content: (meta?.businessLogic as string) || m.content,
    };

    if (m.role === "assistant") {
      msg.thinkingStatus = "AI 分析完成";
      const questions = meta?.questions;
      if (meta?.hasAmbiguity && Array.isArray(questions)) {
        msg.clarifyQuestions = (questions as string[]).map((q, i) => ({
          id: i + 1,
          text: q,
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
    // store attachmentIds in metadata for future reference
    metadata: attachmentIds?.length ? {attachmentIds} : undefined,
  });

  // Build conversation history for prompt
  const history = await db
    .select()
    .from(conversations)
    .where(eq(conversations.requirementId, id))
    .orderBy(asc(conversations.createdAt));

  const conversationHistory = history
    .filter((m) => m.role !== "system")
    .map((m) => `[${m.role === "assistant" ? "AI" : "用户"}]: ${m.content}`)
    .join("\n\n");

  // Fetch project context + code context for grounded clarification
  let projectContext: PromptProjectContext | undefined;
  try {
    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, requirement.projectId));

    if (project) {
      projectContext = {
        name: project.name,
        techStack: (project.techStack as string[]) || [],
        fileTree: project.fileTree || undefined,
      };

      // Retrieve code context from cloned repo
      const [analysis] = await db
        .select()
        .from(projectAnalyses)
        .where(
          and(
            eq(projectAnalyses.projectId, project.id),
            eq(projectAnalyses.status, "done"),
          ),
        )
        .orderBy(desc(projectAnalyses.createdAt))
        .limit(1);

      if (analysis?.repoDir) {
        const searchText = `${requirement.title}\n${message}`;
        const result = await retrieveCodeContext(searchText, analysis.repoDir);
        projectContext.codeContext = result.formattedContext || undefined;
      }

      // Retrieve knowledge base context
      try {
        const searchText = `${requirement.title}\n${message}`;
        const kbResult = await searchKnowledge(searchText, project.id);
        projectContext.knowledgeContext =
          kbResult.formattedContext || undefined;
      } catch (kbErr) {
        console.warn("[chat] knowledge retrieval failed:", kbErr);
      }
    }
  } catch (err) {
    console.warn("[chat] project context retrieval failed:", err);
  }

  // Call AI
  const systemPrompt = clarifyPrompt(conversationHistory, projectContext);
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
    questions?: string[];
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

  // Save AI response
  await db.insert(conversations).values({
    requirementId: id,
    role: "assistant",
    content: aiResponse,
    metadata: parsed,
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
    questions: parsed.questions ?? [],
    content: parsed.content,
  });
}
