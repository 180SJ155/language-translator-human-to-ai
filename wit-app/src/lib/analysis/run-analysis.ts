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

export type ClarifyCategory = "business" | "edgeCase" | "techChoice";

export interface ClarifyOption {
  label: string;
  value: string;
  recommended?: boolean;
}

export interface CategorizedQuestion {
  category: ClarifyCategory;
  text: string;
  options?: ClarifyOption[];
  allowOther?: boolean;
}

/** 分析任务完成后返回给前端的结构（作为 bullmq job 的 returnvalue）。 */
export interface AnalysisResult {
  requirementTitle: string;
  businessLogic?: string;
  hasAmbiguity: boolean;
  questions: CategorizedQuestion[];
  riskHints: string[];
}

const VALID_CATEGORIES: ClarifyCategory[] = [
  "business",
  "edgeCase",
  "techChoice",
];

function normalizeOptions(raw: unknown): ClarifyOption[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const opts: ClarifyOption[] = [];
  let recommendedSeen = false;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const label = String((item as {label?: unknown}).label ?? "").trim();
    const value = String((item as {value?: unknown}).value ?? "").trim();
    if (!label || !value) continue;
    const recommended =
      !recommendedSeen && (item as {recommended?: unknown}).recommended === true;
    if (recommended) recommendedSeen = true;
    opts.push({label, value, ...(recommended ? {recommended: true} : {})});
  }
  return opts.length > 0 ? opts : undefined;
}

/**
 * 把 AI 返回的 questions（可能是字符串数组、{category,text} 数组，或带 options 的完整结构）
 * 规范化为统一形式。
 *
 * 兼容三种输入：
 * 1. 旧格式 \`string[]\` —— 归入 business 分类，无 options
 * 2. 中间格式 \`{category,text}[]\` —— 无 options
 * 3. 新格式 \`{category,text,options,allowOther}[]\` —— 完整保留
 */
export function normalizeQuestions(
  raw: unknown,
): CategorizedQuestion[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item): CategorizedQuestion | null => {
      if (typeof item === "string") {
        return {
          category: "business",
          text: item,
          allowOther: true,
        };
      }
      if (item && typeof item === "object" && "text" in item) {
        const categoryRaw = (item as {category?: unknown}).category;
        const category: ClarifyCategory = VALID_CATEGORIES.includes(
          categoryRaw as ClarifyCategory,
        )
          ? (categoryRaw as ClarifyCategory)
          : "business";
        const text = String((item as {text: unknown}).text ?? "");
        const options = normalizeOptions((item as {options?: unknown}).options);
        const allowOtherRaw = (item as {allowOther?: unknown}).allowOther;
        const allowOther =
          typeof allowOtherRaw === "boolean" ? allowOtherRaw : true;
        const base: CategorizedQuestion = {category, text, allowOther};
        if (options) base.options = options;
        return base;
      }
      return null;
    })
    .filter(
      (q): q is CategorizedQuestion => q !== null && q.text.trim().length > 0,
    );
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
    questions?: unknown;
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

  const normalizedQuestions = normalizeQuestions(parsed.questions);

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
      metadata: {...parsed, questions: normalizedQuestions},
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
    questions: normalizedQuestions,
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
