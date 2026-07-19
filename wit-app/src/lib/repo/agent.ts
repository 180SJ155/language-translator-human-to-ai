import path from "path";
import fs from "fs/promises";
import fg from "fast-glob";
import OpenAI from "openai";
import {getTextClient} from "@/lib/ai/providers";
import type {AnalysisReport} from "./analyzer";
import {searchCode, semanticCodeSearch} from "./code-search";

const IGNORE_PATTERNS = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/__pycache__/**",
  "**/*.min.js",
  "**/*.min.css",
  "**/*.map",
];

// ── Tool definitions ───────────────────────────────────

const TOOLS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "semantic_search",
      description:
        "按自然语言语义检索代码（基于向量索引）。首选工具：输入一句话描述你想找的功能/逻辑（如“用户登录鉴权流程”“任务派发逻辑”），返回最相关的若干代码符号片段（含文件、行号、符号名）。中文描述也能匹配英文标识符，比 grep 更适合“找功能/找业务逻辑”。",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "对目标代码的自然语言描述，尽量具体",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description:
        "读取仓库中指定文件的内容。优先使用 grep_search 找到行号后，再用 startLine/endLine 只读取相关片段，避免读取整个文件。",
      parameters: {
        type: "object",
        properties: {
          filePath: {
            type: "string",
            description: "相对于仓库根目录的文件路径，如 src/lib/db/schema.ts",
          },
          startLine: {
            type: "number",
            description:
              "起始行号（1-based，可选）。grep_search 返回行号后，取匹配行前 10 行作为起始",
          },
          endLine: {
            type: "number",
            description: "结束行号（1-based，可选）。通常读取 40-80 行已足够",
          },
        },
        required: ["filePath"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_directory",
      description:
        "列出指定目录下的文件和子目录。仅在完全不知道文件位置时使用，优先用 grep_search 代替。",
      parameters: {
        type: "object",
        properties: {
          dirPath: {
            type: "string",
            description: "目录路径，用 . 表示仓库根目录",
          },
        },
        required: ["dirPath"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "grep_search",
      description:
        "在仓库代码中搜索关键词，返回匹配行及前后各 3 行上下文。这是最高效的工具，通常一次搜索就能定位问题，避免不必要的 read_file。",
      parameters: {
        type: "object",
        properties: {
          pattern: {
            type: "string",
            description: "搜索关键词（大小写不敏感）",
          },
          fileGlob: {
            type: "string",
            description:
              "限定搜索的文件类型，如 **/*.ts。不提供时搜索所有代码文件。",
          },
        },
        required: ["pattern"],
      },
    },
  },
];

// ── Tool execution ─────────────────────────────────────

async function executeTool(
  name: string,
  args: Record<string, string>,
  repoDir: string,
  projectId: string,
): Promise<string> {
  // Security: resolve and verify path stays within repoDir
  const safeResolve = (rel: string) => {
    const abs = path.resolve(repoDir, rel);
    if (!abs.startsWith(path.resolve(repoDir))) {
      throw new Error("Access denied: path outside repo directory");
    }
    return abs;
  };

  if (name === "semantic_search") {
    const query = args.query ?? "";
    if (!query.trim()) return "请提供检索描述";
    const hits = await semanticCodeSearch(query, projectId, 6);
    if (hits.length === 0) {
      return "语义索引未命中（可能项目尚未建立源码索引），请改用 grep_search 搜索具体标识符。";
    }
    return hits
      .map((h) => {
        const sym = h.symbolName ? ` · ${h.symbolKind} ${h.symbolName}` : "";
        const body =
          h.chunkText.length > 1200
            ? h.chunkText.slice(0, 1200) + "\n... (截断，可用 read_file 读取完整片段)"
            : h.chunkText;
        return `── ${h.filePath}:${h.startLine}-${h.endLine}${sym} ──\n${body}`;
      })
      .join("\n\n");
  }

  if (name === "read_file") {
    const filePath = (args.filePath ?? "").replace(/\\/g, "/");
    const startLine = args.startLine
      ? Math.max(1, parseInt(String(args.startLine), 10))
      : undefined;
    const endLine = args.endLine
      ? parseInt(String(args.endLine), 10)
      : undefined;
    try {
      const abs = safeResolve(filePath);
      const raw = await fs.readFile(abs, "utf-8");
      const allLines = raw.split("\n");
      if (startLine !== undefined) {
        const start = startLine - 1;
        const end =
          endLine !== undefined
            ? Math.min(endLine, allLines.length)
            : Math.min(start + 80, allLines.length);
        const slice = allLines.slice(start, end);
        return (
          `// ${filePath} (lines ${start + 1}-${end} of ${allLines.length})\n` +
          slice.join("\n")
        );
      }
      // No range: return up to 4000 chars with hint to use line ranges
      if (raw.length > 4000) {
        return (
          raw.slice(0, 4000) +
          `\n... (truncated — ${allLines.length} lines total, use startLine/endLine to read specific sections)`
        );
      }
      return raw;
    } catch {
      return `文件不存在或无法读取: ${filePath}`;
    }
  }

  if (name === "list_directory") {
    const dirPath = (args.dirPath ?? ".").replace(/\\/g, "/");
    try {
      const abs = safeResolve(dirPath);
      const entries = await fs.readdir(abs, {withFileTypes: true});
      const lines = entries
        .filter((e) => e.name !== ".git" && e.name !== "node_modules")
        .map((e) => `${e.isDirectory() ? "[DIR] " : "[FILE]"} ${e.name}`)
        .join("\n");
      return lines || "(空目录)";
    } catch {
      return `目录不存在: ${dirPath}`;
    }
  }

  if (name === "grep_search") {
    const pattern = args.pattern ?? "";
    const fileGlob =
      args.fileGlob ?? "**/*.{ts,tsx,js,jsx,py,go,rs,java,rb,php,vue,svelte}";
    const files = await fg(fileGlob, {
      cwd: repoDir,
      ignore: IGNORE_PATTERNS,
      onlyFiles: true,
    });

    const CONTEXT = 3; // lines above and below each match
    const results: string[] = [];
    let matchCount = 0;

    for (const file of files.slice(0, 150)) {
      if (matchCount >= 30) break;
      try {
        const content = await fs.readFile(path.join(repoDir, file), "utf-8");
        const lines = content.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(pattern.toLowerCase())) {
            const ctxStart = Math.max(0, i - CONTEXT);
            const ctxEnd = Math.min(lines.length - 1, i + CONTEXT);
            const block = [`── ${file}:${i + 1} ──`];
            for (let j = ctxStart; j <= ctxEnd; j++) {
              block.push(`${j === i ? "→" : " "} ${j + 1}: ${lines[j]}`);
            }
            results.push(block.join("\n"));
            matchCount++;
            if (matchCount >= 30) break;
          }
        }
      } catch {
        // skip unreadable files
      }
    }

    return results.length > 0 ? results.join("\n\n") : "未找到匹配内容";
  }

  return "未知工具";
}

// ── Agent events ───────────────────────────────────────

export type AgentEvent =
  | {type: "tool_call"; toolName: string; toolInput: string}
  | {type: "tool_result"; toolName: string; preview: string}
  | {type: "token"; content: string}
  | {type: "done"}
  | {type: "error"; message: string};

// ── ReAct agent loop ───────────────────────────────────

export async function* runAgent(
  question: string,
  repoDir: string,
  report: AnalysisReport,
  history: Array<{role: "user" | "assistant"; content: string}>,
  projectId: string,
): AsyncGenerator<AgentEvent> {
  const {client, model: MODEL} = getTextClient();

  // Pre-search: 语义检索（有源码索引时）→ 否则回退关键词 grep
  let preSearchContext = "";
  try {
    const result = await searchCode(question, {
      projectId,
      repoDir,
      maxSnippets: 6,
      maxTotalChars: 6_000,
    });
    if (result.formattedContext) {
      preSearchContext = `\n## 预检索结果（与问题语义最相关的代码片段）\n${result.formattedContext}`;
    }
  } catch {
    // pre-search failure is non-fatal
  }

  const coreModulesText = report.coreModules
    .slice(0, 20)
    .map((m) => `- ${m.name} → ${m.path}：${m.responsibility}`)
    .join("\n");

  const systemPrompt = `你是一个代码库分析助手，帮助用户理解项目源码。你必须高效、准确地回答问题。

## 回答策略（严格按优先级执行）
1. **直接回答**：如果问题根据「项目概述」「核心模块」或「预检索结果」已经可以回答，直接给出答案，不要调用任何工具。
2. **语义检索**：要“找某个功能/业务逻辑在哪实现”时，首选 semantic_search，用一句自然语言描述目标。
3. **grep 精准搜索**：已知确切标识符（函数名、路由路径、变量名）时用 grep_search。
4. **精准读取**：拿到文件与行号后，用 read_file + startLine/endLine 只读取 30-80 行的相关片段。
5. **及时收敛**：找到关键代码后立即组织回答，不要继续探索。

## 工具使用策略
- **semantic_search**：找功能/业务逻辑首选。输入自然语言（如“用户登录鉴权流程”），中文也能匹配英文代码，避免为找一个功能反复 grep。
- **grep_search**：已知确切标识符时用，搜具体的名字，不要搜泛泛的词（如"功能"、"实现"）。
- **read_file**：配合返回的行号使用，用 startLine/endLine 只读需要的部分，不要读整个文件。
- **list_directory**：仅在你完全不知道文件位置时才用。
- 每次回答最多 3-4 次工具调用。如果还没找到答案，基于已有信息给出最佳回答。

## 项目概述
${report.overview}

## 技术栈
${report.techStack.map((t) => `- ${t.name}: ${t.role}`).join("\n")}

## 核心模块（含路径，定位文件时优先参考）
${coreModulesText}
${preSearchContext}`;

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    {role: "system", content: systemPrompt},
    ...history,
    {role: "user", content: question},
  ];

  // ReAct loop with streaming: max 8 tool-call rounds
  for (let round = 0; round < 8; round++) {
    let stream: AsyncIterable<OpenAI.Chat.Completions.ChatCompletionChunk>;
    try {
      stream = await client.chat.completions.create({
        model: MODEL,
        messages,
        tools: TOOLS,
        tool_choice: "auto",
        stream: true,
      });
    } catch (err) {
      yield {type: "error", message: String(err)};
      return;
    }

    // Accumulate streaming chunks
    let finishReason: string | null = null;
    const toolCallAccum = new Map<
      number,
      {id: string; name: string; arguments: string}
    >();

    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta;
      const reason = chunk.choices[0]?.finish_reason;
      if (reason) finishReason = reason;

      // Stream content tokens to the client immediately
      if (delta?.content) {
        yield {type: "token", content: delta.content};
      }

      // Accumulate tool call argument deltas
      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index;
          if (!toolCallAccum.has(idx)) {
            toolCallAccum.set(idx, {id: "", name: "", arguments: ""});
          }
          const acc = toolCallAccum.get(idx)!;
          if (tc.id) acc.id = tc.id;
          if (tc.function?.name) acc.name = tc.function.name;
          if (tc.function?.arguments) acc.arguments += tc.function.arguments;
        }
      }
    }

    if (finishReason === "tool_calls" && toolCallAccum.size > 0) {
      const toolCalls = Array.from(toolCallAccum.entries())
        .sort(([a], [b]) => a - b)
        .map(([, tc]) => ({
          id: tc.id,
          type: "function" as const,
          function: {name: tc.name, arguments: tc.arguments},
        }));

      messages.push({role: "assistant", content: null, tool_calls: toolCalls});

      for (const tc of toolCalls) {
        let args: Record<string, string>;
        try {
          args = JSON.parse(tc.function.arguments || "{}") as Record<
            string,
            string
          >;
        } catch {
          args = {};
        }

        yield {
          type: "tool_call",
          toolName: tc.function.name,
          toolInput: tc.function.arguments,
        };

        let result: string;
        try {
          result = await executeTool(tc.function.name, args, repoDir, projectId);
        } catch (err) {
          result = `工具执行错误: ${String(err)}`;
        }

        yield {
          type: "tool_result",
          toolName: tc.function.name,
          preview: result.slice(0, 200),
        };

        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: result,
        });
      }
    } else {
      // Final answer already streamed token by token
      yield {type: "done"};
      return;
    }
  }

  yield {
    type: "token",
    content:
      "\n\n> 推理步数已达上限。如果问题尚未完全解答，请尝试：\n> 1. 提供更具体的关键词（如函数名、文件名、路由路径）\n> 2. 缩小问题范围，一次只问一个具体问题\n> 3. 参考上方已检索到的代码片段，提出更精准的追问",
  };
  yield {type: "done"};
}
