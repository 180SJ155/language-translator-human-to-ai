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
import {buildRequirementContext} from "@/lib/requirements/context";

/** 分析任务完成后返回给前端的结构（作为 bullmq job 的 returnvalue）。 */
export interface AnalysisResult {
  requirementTitle: string;
  businessLogic?: string;
  hasAmbiguity: boolean;
  questions: string[];
  riskHints: string[];
}

/** 进度回调，用于向 bullmq 上报 0-100 的进度。 */
export type ProgressReporter = (progress: number) => void | Promise<void>;

type AttachmentRow = typeof requirementAttachments.$inferSelect;

/**
 * 需求初次 AI 分析的长耗时逻辑（从原同步路由中提取）。
 *
 * 该函数由 BullMQ worker 调用执行：拉取上下文 → 调用 AI → 解析结果 →
 * 写入对话记录并更新需求状态。任何 AI 调用失败都会把需求状态回退为 draft
 * 并抛出错误，以便 worker 将任务标记为 failed。
 */
export async function runRequirementAnalysis(
  requirementId: string,
  onProgress?: ProgressReporter,
): Promise<AnalysisResult> {
  const report = async (p: number) => {
    if (onProgress) await onProgress(p);
  };

  await report(5);

  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, requirementId));

  if (!requirement) {
    throw new Error(`requirement not found: ${requirementId}`);
  }

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, requirement.projectId));

  if (!project) {
    throw new Error(`project not found for requirement: ${requirementId}`);
  }

  await report(15);

  // 统一上下文：项目基因 + 结构化分析报告 + 源码语义检索 + 知识库 RAG
  const requirementText = `${requirement.title}\n${requirement.rawText || ""}`;
  const ctx = await buildRequirementContext({
    projectId: project.id,
    query: requirementText,
  });

  await report(40);

  const systemPrompt = analyzePrompt(ctx.promptContext);

  const attachments = await db
    .select()
    .from(requirementAttachments)
    .where(eq(requirementAttachments.requirementId, requirementId));

  const attachmentsSection =
    attachments.length > 0 ? buildAttachmentsSection(attachments) : "";

  const userContent =
    `## 需求标题\n${requirement.title}\n\n## 需求描述\n${requirement.rawText || "（无详细描述）"}` +
    (attachmentsSection ? `\n\n${attachmentsSection}` : "");

  await report(50);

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
      .where(eq(requirements.id, requirementId));
    throw err instanceof Error ? err : new Error(String(err));
  }

  await report(80);

  let parsed: {
    businessLogic?: string;
    hasAmbiguity?: boolean;
    questions?: string[];
    riskHints?: string[];
  };

  try {
    const jsonMatch =
      aiResponse.match(/```json\s*([\s\S]*?)\s*```/) ||
      aiResponse.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[1] || jsonMatch[0] : aiResponse);
  } catch {
    parsed = {businessLogic: aiResponse, hasAmbiguity: false, questions: []};
  }

  await db.insert(conversations).values([
    {
      requirementId,
      role: "system",
      content: systemPrompt,
    },
    {
      requirementId,
      role: "user",
      content: userContent,
    },
    {
      requirementId,
      role: "assistant",
      content: aiResponse,
      metadata: parsed,
    },
  ]);

  const newStatus = parsed.hasAmbiguity ? "clarifying" : "confirmed";
  await db
    .update(requirements)
    .set({status: newStatus, updatedAt: new Date()})
    .where(eq(requirements.id, requirementId));

  await report(100);

  return {
    requirementTitle: requirement.title,
    businessLogic: parsed.businessLogic,
    hasAmbiguity: parsed.hasAmbiguity ?? false,
    questions: parsed.questions ?? [],
    riskHints: parsed.riskHints ?? [],
  };
}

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
