/**
 * web_search skill（P1）—— 调 Tavily Search API。
 *
 * 环境变量：
 *   TAVILY_API_KEY  必填；缺则 execute 抛错，runChat 会把错误作为 tool_result 喂回 LLM
 *
 * config.provider 可切到 "serper"（P5 再实现），目前默认 tavily。
 */

import type {BaseSkill} from "../base";
import {truncateOutput} from "../base";

interface TavilyResult {
  title: string;
  url: string;
  content: string;
  score?: number;
}

async function tavilySearch(query: string, maxResults: number): Promise<TavilyResult[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error("TAVILY_API_KEY 未配置");
  }
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      search_depth: "advanced",
      include_answer: true,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Tavily ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    answer?: string;
    results?: TavilyResult[];
  };
  return data.results ?? [];
}

export const webSearchSkill: BaseSkill = {
  name: "web_search",
  description:
    "联网检索最新信息（新闻、文档、技术资料、库的最新 API 等）。输入一句查询，返回若干条带 URL 与摘要的结果。当问题需要最新事实或项目之外的知识时使用。",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "查询关键词或自然语言描述",
      },
      max_results: {
        type: "number",
        description: "返回结果条数上限，默认 5",
      },
    },
    required: ["query"],
  },
  maxOutputChars: 4000,
  async execute(
    args: Record<string, string | number | boolean>,
  ) {
    const query = String(args.query || "").trim();
    if (!query) return "query is required";
    const maxResults = Math.min(10, Number(args.max_results) || 5);

    const results = await tavilySearch(query, maxResults);
    if (results.length === 0) {
      return `未找到与 "${query}" 相关的结果`;
    }

    const lines = results.map((r, i) => {
      const score = r.score ? ` (score: ${r.score.toFixed(2)})` : "";
      return `[${i + 1}] ${r.title}${score}\n    ${r.url}\n    ${r.content.slice(0, 300).replace(/\s+/g, " ")}`;
    });
    return truncateOutput(
      `查询：${query}\n找到 ${results.length} 条结果：\n\n${lines.join("\n\n")}`,
      4000,
    );
  },
};
