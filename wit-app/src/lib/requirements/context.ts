/**
 * 需求流水线统一上下文管道。
 *
 * 此前 analyze / clarify / confirm / compile 各自零散地拼装上下文，导致：
 *   - confirm 阶段完全丢失代码与知识库（只转写最后一轮 businessLogic）
 *   - AnalysisReport（结构化项目认知）只在 compile 用
 *   - 代码检索还停留在关键词 grep
 *
 * 这里集中组装：项目基因 + AnalysisReport 结构化认知 + 源码语义检索 + 知识库 RAG，
 * 让四个阶段共用同一份高质量上下文，消除断层。代码检索走 searchCode（语义优先、grep 兜底）。
 */

import {db} from "@/lib/db";
import {projects, projectAnalyses} from "@/lib/db/schema";
import {eq, and, desc} from "drizzle-orm";
import type {AnalysisReport} from "@/lib/repo/analyzer";
import {searchCode} from "@/lib/repo/code-search";
import {searchKnowledge} from "@/lib/knowledge/retriever";
import type {PromptProjectContext} from "@/lib/ai/prompts";

export interface BuildContextOptions {
  projectId: string;
  /** 用于代码/知识库检索的查询文本（需求标题+描述、或本轮对话+确认单等） */
  query: string;
  /** 是否检索源码，默认 true */
  includeCode?: boolean;
  /** 是否检索知识库，默认 true */
  includeKnowledge?: boolean;
  /** 代码上下文字符上限 */
  maxCodeChars?: number;
  /** 代码片段数量上限 */
  maxCodeSnippets?: number;
}

export interface RequirementContext {
  /** 直接可注入到 analyze/clarify prompt 的项目上下文（含 code/KB/report） */
  promptContext: PromptProjectContext;
  /** 结构化分析报告文本（compile 使用） */
  analysisReportText?: string;
  /** 检索到的代码片段格式化文本 */
  codeContext?: string;
  /** 知识库片段格式化文本 */
  knowledgeContext?: string;
  /** 仓库本地目录（可能不存在） */
  repoDir?: string;
  /** 项目基本信息 */
  project?: {id: string; name: string; techStack: string[]; fileTree?: string};
}

/**
 * 组装需求分析所需的完整上下文。所有检索失败均降级为空字符串，不抛出。
 */
export async function buildRequirementContext(
  opts: BuildContextOptions,
): Promise<RequirementContext> {
  const includeCode = opts.includeCode ?? true;
  const includeKnowledge = opts.includeKnowledge ?? true;

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, opts.projectId));

  if (!project) {
    return {promptContext: {name: "未命名项目", techStack: []}};
  }

  const techStack = (project.techStack as string[]) || [];

  // 最新完成的仓库分析：拿 repoDir + 结构化报告
  let analysisReportText: string | undefined;
  let repoDir: string | undefined;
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

    if (analysis?.report) {
      analysisReportText = formatAnalysisReport(
        project.name,
        analysis.report as AnalysisReport,
      );
    }
    repoDir = analysis?.repoDir || undefined;
  } catch (err) {
    console.warn("[req-context] analysis lookup failed:", err);
  }

  // 源码语义检索（有索引走向量，否则 grep 兜底）
  let codeContext: string | undefined;
  if (includeCode) {
    try {
      const result = await searchCode(opts.query, {
        projectId: project.id,
        repoDir,
        maxSnippets: opts.maxCodeSnippets ?? 8,
        maxTotalChars: opts.maxCodeChars ?? 10_000,
      });
      codeContext = result.formattedContext || undefined;
    } catch (err) {
      console.warn("[req-context] code search failed:", err);
    }
  }

  // 知识库 RAG
  let knowledgeContext: string | undefined;
  if (includeKnowledge) {
    try {
      const kb = await searchKnowledge(opts.query, project.id);
      knowledgeContext = kb.formattedContext || undefined;
    } catch (err) {
      console.warn("[req-context] knowledge search failed:", err);
    }
  }

  return {
    promptContext: {
      name: project.name,
      techStack,
      fileTree: project.fileTree || undefined,
      codeContext,
      knowledgeContext,
      analysisReport: analysisReportText,
    },
    analysisReportText,
    codeContext,
    knowledgeContext,
    repoDir,
    project: {
      id: project.id,
      name: project.name,
      techStack,
      fileTree: project.fileTree || undefined,
    },
  };
}

/** 把 AnalysisReport 压成紧凑的结构化文本供 prompt 注入。 */
export function formatAnalysisReport(
  projectName: string,
  r: AnalysisReport,
): string {
  return [
    `- 项目：${projectName}`,
    `- 概述：${r.overview}`,
    `- 技术栈：${r.techStack?.map((t) => `${t.name}（${t.role}）`).join(", ")}`,
    `- 核心模块：\n${r.coreModules
      ?.map((m) => `  • ${m.name} (${m.path}): ${m.responsibility}`)
      .join("\n")}`,
    `- 数据流：${r.dataFlow}`,
    `- 目录结构：${r.directoryStructure}`,
  ].join("\n");
}
