/**
 * 通用聊天上下文管道（P0）。
 *
 * 与 src/lib/requirements/context.ts 的 buildRequirementContext 同源，但
 *   1. 不强制要求 projectId（global chat 时为空）
 *   2. 把检索结果整理为 systemPromptSections 数组，方便 runner 直接拼到 system 末尾
 *   3. 不复制检索逻辑，仅薄包装
 *
 * P2 起，本函数返回的 sections 还会被 agent.system_prompt 修饰。
 */

import {
  buildRequirementContext,
  type RequirementContext,
} from "@/lib/requirements/context";

export interface ChatContextOptions {
  /** 绑定的项目（不绑可为空，对应全局对话） */
  projectId?: string;
  /** 当轮用户提问，作为代码/知识库检索的 query */
  query: string;
}

export interface ChatContextSection {
  /** section 标题，用于在 prompt 中显式分割 */
  title: string;
  /** section 正文 */
  body: string;
}

export interface ChatContext {
  /** 直接可注入到 chat system prompt 的 sections，按顺序拼接 */
  sections: ChatContextSection[];
  /** 内部使用的项目基因（如果有） */
  project?: RequirementContext["project"];
  /** 仓库目录（如果有） */
  repoDir?: string;
}

export async function buildChatContext(
  opts: ChatContextOptions,
): Promise<ChatContext> {
  const sections: ChatContextSection[] = [];

  if (!opts.projectId) {
    // 全局对话：无项目基因
    return {sections};
  }

  const ctx = await buildRequirementContext({
    projectId: opts.projectId,
    query: opts.query,
  });

  // 项目基因（基础信息 + 技术栈 + 目录结构）
  if (ctx.project) {
    const parts: string[] = [
      `- 项目名称：${ctx.project.name}`,
      `- 技术栈：${ctx.project.techStack.join(", ") || "未指定"}`,
    ];
    if (ctx.project.fileTree) {
      parts.push(`- 目录结构：\n\`\`\`\n${ctx.project.fileTree}\n\`\`\``);
    }
    sections.push({title: "项目基因", body: parts.join("\n")});
  }

  // 结构化分析报告
  if (ctx.analysisReportText) {
    sections.push({
      title: "项目结构化认知",
      body: ctx.analysisReportText,
    });
  }

  // 源码片段
  if (ctx.codeContext) {
    sections.push({
      title: "项目相关代码片段",
      body: ctx.codeContext,
    });
  }

  // 知识库片段
  if (ctx.knowledgeContext) {
    sections.push({
      title: "知识库参考",
      body: ctx.knowledgeContext,
    });
  }

  return {sections, project: ctx.project, repoDir: ctx.repoDir};
}

/** 把 sections 渲染为可直接拼到 system prompt 末尾的文本块。 */
export function renderChatContext(sections: ChatContextSection[]): string {
  if (sections.length === 0) return "";
  return sections
    .map((s) => `## ${s.title}\n${s.body}`)
    .join("\n\n");
}
