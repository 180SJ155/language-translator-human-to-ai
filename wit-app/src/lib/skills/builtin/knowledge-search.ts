/**
 * knowledge_search skill（P1）—— 包一层项目知识库检索。
 *
 * 直接复用 searchKnowledge()，把 formattedContext 作为 tool_result 返回。
 * 当 session 未绑项目时，返回提示让 LLM 改用其他方式。
 */

import type {BaseSkill, SkillContext} from "../base";
import {truncateOutput} from "../base";
import {searchKnowledge} from "@/lib/knowledge/retriever";

export const knowledgeSearchSkill: BaseSkill = {
  name: "knowledge_search",
  description:
    "检索当前项目的知识库（PRD、设计稿、会议纪要、业务规则等）。输入一句查询，返回若干条带来源标注的知识片段。当用户问题涉及项目业务规则或历史决策时首选。",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "查询关键词或自然语言描述",
      },
    },
    required: ["query"],
  },
  maxOutputChars: 4000,
  async execute(
    args: Record<string, string | number | boolean>,
    ctx: SkillContext,
  ) {
    const query = String(args.query || "").trim();
    if (!query) return "query is required";
    if (!ctx.projectId) {
      return "当前会话未绑定项目，无法检索知识库。请让用户切换到项目对话，或改用 web_search。";
    }

    const result = await searchKnowledge(query, ctx.projectId, {
      topK: 5,
      maxChars: 4000,
    });
    if (!result.formattedContext) {
      return `知识库中未找到与 "${query}" 相关的内容`;
    }
    return truncateOutput(result.formattedContext, 4000);
  },
};
