import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  requirements,
  conversations,
  projects,
  requirementAttachments,
} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {analyzePrompt} from "@/lib/ai/prompts";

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

  // Build prompt and call AI
  const systemPrompt = analyzePrompt({
    name: project.name,
    techStack: (project.techStack as string[]) || [],
    fileTree: project.fileTree || undefined,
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
  const lines: string[] = ["## 附件素材（AI 视觉解析结果）"];
  rows.forEach((a, idx) => {
    const label = a.filePath.split("/").pop() ?? `附件${idx + 1}`;
    const vision = a.visionAnalysis as Record<string, unknown> | null;
    const isImage = /^image\//i.test(a.fileType);

    if (isImage && vision?.description) {
      lines.push(
        `\n### 图片 ${idx + 1}：${label}\n${vision.description as string}`,
      );
    } else if (isImage) {
      lines.push(`\n### 图片 ${idx + 1}：${label}\n（图片视觉解析不可用）`);
    } else {
      lines.push(
        `\n### 文件 ${idx + 1}：${label}（${a.fileType}）\n（非图片附件，已作为需求背景材料上传）`,
      );
    }
  });
  return lines.join("\n");
}
