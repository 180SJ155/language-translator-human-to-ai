import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  requirements,
  conversations,
  projects,
  projectAnalyses,
  requirementAttachments,
} from "@/lib/db/schema";
import {eq, desc, and} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {analyzePrompt} from "@/lib/ai/prompts";
import {retrieveCodeContext} from "@/lib/repo/code-context";
import {searchKnowledge} from "@/lib/knowledge/retriever";

// POST /api/requirements/[id]/analyze — initial AI analysis
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  // Fetch the requirement
  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  // Fetch the project
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, requirement.projectId));

  if (!project) {
    return NextResponse.json({error: "project not found"}, {status: 404});
  }

  // Update status to analyzing
  await db
    .update(requirements)
    .set({status: "analyzing", updatedAt: new Date()})
    .where(eq(requirements.id, id));

  // Retrieve code context from cloned repo (if project analysis exists)
  let codeContext: string | undefined;
  try {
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
      const requirementText = `${requirement.title}\n${requirement.rawText || ""}`;
      const result = await retrieveCodeContext(requirementText, analysis.repoDir);
      codeContext = result.formattedContext || undefined;
    }
  } catch (err) {
    console.warn("[analyze] code context retrieval failed:", err);
  }

  // Retrieve knowledge base context
  let knowledgeContext: string | undefined;
  try {
    const requirementText = `${requirement.title}\n${requirement.rawText || ""}`;
    const kbResult = await searchKnowledge(requirementText, project.id);
    knowledgeContext = kbResult.formattedContext || undefined;
  } catch (err) {
    console.warn("[analyze] knowledge retrieval failed:", err);
  }

  // Build prompt and call AI
  const systemPrompt = analyzePrompt({
    name: project.name,
    techStack: (project.techStack as string[]) || [],
    fileTree: project.fileTree || undefined,
    codeContext,
    knowledgeContext,
  });

  // Load attachments and append vision analysis to user content
  const attachments = await db
    .select()
    .from(requirementAttachments)
    .where(eq(requirementAttachments.requirementId, id));

  const attachmentsSection =
    attachments.length > 0 ? buildAttachmentsSection(attachments) : "";

  const userContent =
    `## 需求标题\n${requirement.title}\n\n## 需求描述\n${requirement.rawText || "（无详细描述）"}` +
    (attachmentsSection ? `\n\n${attachmentsSection}` : "");

  let aiResponse: string;
  try {
    aiResponse = await chat([
      {role: "system", content: systemPrompt},
      {role: "user", content: userContent},
    ]);
  } catch (err) {
    console.error("[analyze] AI call failed:", err);
    await db
      .update(requirements)
      .set({status: "draft", updatedAt: new Date()})
      .where(eq(requirements.id, id));
    return NextResponse.json(
      {error: "AI service error", detail: String(err)},
      {status: 502},
    );
  }

  // Parse AI response
  let parsed: {
    businessLogic?: string;
    hasAmbiguity?: boolean;
    questions?: string[];
    riskHints?: string[];
  };

  try {
    // Extract JSON from possible markdown code block
    const jsonMatch =
      aiResponse.match(/```json\s*([\s\S]*?)\s*```/) ||
      aiResponse.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[1] || jsonMatch[0] : aiResponse);
  } catch {
    parsed = {businessLogic: aiResponse, hasAmbiguity: false, questions: []};
  }

  // Save conversation records
  await db.insert(conversations).values([
    {
      requirementId: id,
      role: "system",
      content: systemPrompt,
    },
    {
      requirementId: id,
      role: "user",
      content: userContent,
    },
    {
      requirementId: id,
      role: "assistant",
      content: aiResponse,
      metadata: parsed,
    },
  ]);

  // Update status
  const newStatus = parsed.hasAmbiguity ? "clarifying" : "confirmed";
  await db
    .update(requirements)
    .set({status: newStatus, updatedAt: new Date()})
    .where(eq(requirements.id, id));

  return NextResponse.json({
    requirementTitle: requirement.title,
    businessLogic: parsed.businessLogic,
    hasAmbiguity: parsed.hasAmbiguity ?? false,
    questions: parsed.questions ?? [],
    riskHints: parsed.riskHints ?? [],
  });
}

// ── Helper ────────────────────────────────────────────

type AttachmentRow = typeof requirementAttachments.$inferSelect;

function buildAttachmentsSection(rows: AttachmentRow[]): string {
  const lines: string[] = ["## 附件素材内容提取"];
  rows.forEach((a, idx) => {
    const label = a.fileName || a.filePath.split("/").pop() || `附件${idx + 1}`;
    const vision = a.visionAnalysis as Record<string, unknown> | null;

    if (vision?.description) {
      lines.push(
        `\n### 附件 ${idx + 1}：${label}\n${vision.description as string}`,
      );
    } else {
      lines.push(`\n### 附件 ${idx + 1}：${label}\n（内容解析不可用）`);
    }
  });
  return lines.join("\n");
}
