/**
 * Auto-indexer: automatically populates the knowledge base from various sources.
 *
 * Triggered at key lifecycle events:
 * - Project analysis completed → extract code patterns, API docs, tech decisions
 * - Requirement confirmed → store business rules as knowledge
 * - Document uploaded → store as knowledge entry
 */

import {indexKnowledgeEntry} from "./retriever";
import type {AnalysisReport} from "@/lib/repo/analyzer";

// ── From project analysis ─────────────────────────────

/**
 * Extract and index knowledge from a completed project analysis report.
 * Called after projectAnalyses.status transitions to 'done'.
 */
export async function indexFromAnalysisReport(
  projectId: string,
  report: AnalysisReport,
  repoUrl: string,
): Promise<string[]> {
  const entryIds: string[] = [];

  // 1. Overview + tech stack
  if (report.overview || report.techStack?.length) {
    const techStackText = report.techStack
      ?.map((t) => `- ${t.name}: ${t.role}`)
      .join("\n");
    const content = [
      report.overview && `## 项目概述\n${report.overview}`,
      techStackText && `## 技术栈\n${techStackText}`,
      report.directoryStructure &&
        `## 目录结构说明\n${report.directoryStructure}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    if (content) {
      const id = await indexKnowledgeEntry({
        projectId,
        title: "项目技术架构概述",
        content,
        sourceType: "code_pattern",
        sourceRef: repoUrl,
        contentType: "markdown",
      });
      entryIds.push(id);
    }
  }

  // 2. Core modules
  if (report.coreModules?.length) {
    const content = report.coreModules
      .map(
        (m) =>
          `### ${m.name}\n- 路径: \`${m.path}\`\n- 职责: ${m.responsibility}`,
      )
      .join("\n\n");

    const id = await indexKnowledgeEntry({
      projectId,
      title: "核心模块说明",
      content: `## 核心模块\n\n${content}`,
      sourceType: "code_pattern",
      sourceRef: repoUrl,
      contentType: "markdown",
    });
    entryIds.push(id);
  }

  // 3. Data flow
  if (report.dataFlow) {
    const id = await indexKnowledgeEntry({
      projectId,
      title: "数据流描述",
      content: `## 数据流\n${report.dataFlow}`,
      sourceType: "api_doc",
      sourceRef: repoUrl,
      contentType: "markdown",
    });
    entryIds.push(id);
  }

  // 4. Design patterns
  if (report.designPatterns?.length) {
    const content = report.designPatterns
      .map((p) => `- ${p}`)
      .join("\n");

    const id = await indexKnowledgeEntry({
      projectId,
      title: "设计模式与架构决策",
      content: `## 设计模式\n${content}`,
      sourceType: "decision",
      sourceRef: repoUrl,
      contentType: "markdown",
    });
    entryIds.push(id);
  }

  // 5. Key insights
  if (report.keyInsights?.length) {
    const content = report.keyInsights
      .map((i) => `- ${i}`)
      .join("\n");

    const id = await indexKnowledgeEntry({
      projectId,
      title: "关键技术洞察",
      content: `## 关键洞察\n${content}`,
      sourceType: "decision",
      sourceRef: repoUrl,
      contentType: "markdown",
    });
    entryIds.push(id);
  }

  return entryIds;
}

// ── From requirement confirmation ─────────────────────

/**
 * Store confirmed business logic as a knowledge entry.
 * Called after a requirement is confirmed.
 */
export async function indexFromConfirmedRequirement(
  projectId: string,
  requirementId: string,
  requirementTitle: string,
  businessLogic: string,
): Promise<string> {
  return indexKnowledgeEntry({
    projectId,
    title: `需求: ${requirementTitle}`,
    content: businessLogic,
    sourceType: "business_rule",
    sourceRef: `requirement:${requirementId}`,
    contentType: "markdown",
  });
}

// ── From document upload ──────────────────────────────

/**
 * Index an uploaded document (attachment) as a knowledge entry.
 * Called asynchronously after file upload + text extraction.
 */
export async function indexFromDocument(
  projectId: string,
  fileName: string,
  extractedText: string,
  fileType: string,
  sourceRef?: string,
): Promise<string | null> {
  if (!extractedText || extractedText.trim().length < 50) {
    return null;
  }

  const sourceType = inferDocSourceType(fileName, fileType);
  const {detectContentType} = await import("./chunker");
  const contentType = detectContentType(fileName, fileType);

  return indexKnowledgeEntry({
    projectId,
    title: fileName,
    content: extractedText,
    sourceType,
    sourceRef: sourceRef ?? fileName,
    contentType,
  });
}

function inferDocSourceType(
  fileName: string,
  _fileType: string,
): "requirement_doc" | "prototype" | "design_spec" | "manual" {
  const lower = fileName.toLowerCase();
  if (
    lower.includes("prd") ||
    lower.includes("需求") ||
    lower.includes("spec") ||
    lower.includes("requirement")
  ) {
    return "requirement_doc";
  }
  if (
    lower.includes("原型") ||
    lower.includes("prototype") ||
    lower.includes("mockup") ||
    lower.includes("wireframe")
  ) {
    return "prototype";
  }
  if (
    lower.includes("设计") ||
    lower.includes("design") ||
    lower.includes("ui") ||
    lower.includes("规范")
  ) {
    return "design_spec";
  }
  return "manual";
}
