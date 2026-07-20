/**
 * code_search skill（P1）—— 包一层项目源码语义检索。
 *
 * 直接复用 searchCode()，向量化优先、grep 兜底。
 */

import type {BaseSkill, SkillContext} from "../base";
import {truncateOutput} from "../base";
import {searchCode} from "@/lib/repo/code-search";
import {db} from "@/lib/db";
import {projectAnalyses} from "@/lib/db/schema";
import {and, desc, eq} from "drizzle-orm";

async function lookupRepoDir(projectId: string): Promise<string | null> {
  const [analysis] = await db
    .select({repoDir: projectAnalyses.repoDir})
    .from(projectAnalyses)
    .where(
      and(eq(projectAnalyses.projectId, projectId), eq(projectAnalyses.status, "done")),
    )
    .orderBy(desc(projectAnalyses.createdAt))
    .limit(1);
  return analysis?.repoDir ?? null;
}

export const codeSearchSkill: BaseSkill = {
  name: "code_search",
  description:
    "语义检索当前项目的源码（基于向量索引）。输入一句自然语言描述，返回最相关的代码片段（含文件路径、行号）。当用户问'某功能在哪里实现'或'某业务逻辑的代码在哪'时首选。",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "对目标代码的自然语言描述，尽量具体（如 '用户登录鉴权流程'）",
      },
    },
    required: ["query"],
  },
  maxOutputChars: 5000,
  async execute(
    args: Record<string, string | number | boolean>,
    ctx: SkillContext,
  ) {
    const query = String(args.query || "").trim();
    if (!query) return "query is required";
    if (!ctx.projectId) {
      return "当前会话未绑定项目，无法检索源码。请让用户切换到项目对话。";
    }

    const repoDir = await lookupRepoDir(ctx.projectId);
    const result = await searchCode(query, {
      projectId: ctx.projectId,
      repoDir: repoDir || undefined,
      maxSnippets: 5,
      maxTotalChars: 5000,
    });
    if (!result.formattedContext) {
      return `项目源码中未找到与 "${query}" 相关的片段`;
    }
    return truncateOutput(result.formattedContext, 5000);
  },
};
