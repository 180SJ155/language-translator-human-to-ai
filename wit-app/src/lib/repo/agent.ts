import path from "path";
import fs from "fs/promises";
import fg from "fast-glob";
import OpenAI from "openai";
import type { AnalysisReport } from "./analyzer";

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
      name: "read_file",
      description:
        "读取仓库中指定文件的内容。当需要了解某个模块的实现细节时使用。",
      parameters: {
        type: "object",
        properties: {
          filePath: {
            type: "string",
            description: "相对于仓库根目录的文件路径，如 src/lib/db/schema.ts",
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
        "列出指定目录下的文件和子目录。用于探索项目结构，不确定文件位置时使用。",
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
        "在仓库代码中搜索包含特定关键词的代码行。用于查找函数定义、变量、配置项等。",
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
): Promise<string> {
  // Security: resolve and verify path stays within repoDir
  const safeResolve = (rel: string) => {
    const abs = path.resolve(repoDir, rel);
    if (!abs.startsWith(path.resolve(repoDir))) {
      throw new Error("Access denied: path outside repo directory");
    }
    return abs;
  };

  if (name === "read_file") {
    const filePath = (args.filePath ?? "").replace(/\\/g, "/");
    try {
      const abs = safeResolve(filePath);
      const content = await fs.readFile(abs, "utf-8");
      return content.length > 8000
        ? content.slice(0, 8000) + "\n... (truncated)"
        : content;
    } catch {
      return `文件不存在或无法读取: ${filePath}`;
    }
  }

  if (name === "list_directory") {
    const dirPath = (args.dirPath ?? ".").replace(/\\/g, "/");
    try {
      const abs = safeResolve(dirPath);
      const entries = await fs.readdir(abs, { withFileTypes: true });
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

    const results: string[] = [];
    for (const file of files.slice(0, 60)) {
      if (results.length >= 30) break;
      try {
        const content = await fs.readFile(path.join(repoDir, file), "utf-8");
        const lines = content.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(pattern.toLowerCase())) {
            results.push(`${file}:${i + 1}: ${lines[i].trim()}`);
            if (results.length >= 30) break;
          }
        }
      } catch {
        // skip
      }
    }

    return results.length > 0 ? results.join("\n") : "未找到匹配内容";
  }

  return "未知工具";
}

// ── Agent events ───────────────────────────────────────

export type AgentEvent =
  | { type: "tool_call"; toolName: string; toolInput: string }
  | { type: "tool_result"; toolName: string; preview: string }
  | { type: "token"; content: string }
  | { type: "done" }
  | { type: "error"; message: string };

// ── ReAct agent loop ───────────────────────────────────

export async function* runAgent(
  question: string,
  repoDir: string,
  report: AnalysisReport,
  history: Array<{ role: "user" | "assistant"; content: string }>,
): AsyncGenerator<AgentEvent> {
  const client = new OpenAI({
    apiKey: process.env.DEEPSEEK_API_KEY!,
    baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
  });

  const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-chat";

  const systemPrompt = `你是一个代码库分析助手，专门帮助用户理解项目源码。你拥有三个工具：
- read_file: 读取指定文件内容
- list_directory: 列出目录内容  
- grep_search: 搜索代码关键词

请主动使用工具查找代码来回答问题，而不是凭空猜测。

## 项目概述
${report.overview}

## 技术栈
${report.techStack.map((t) => `- ${t.name}: ${t.role}`).join("\n")}

## 核心模块
${report.coreModules.map((m) => `- ${m.name} (${m.path}): ${m.responsibility}`).join("\n")}`;

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: question },
  ];

  // ReAct loop: max 8 tool-call rounds
  for (let round = 0; round < 8; round++) {
    let response: OpenAI.Chat.Completions.ChatCompletion;
    try {
      response = await client.chat.completions.create({
        model: MODEL,
        messages,
        tools: TOOLS,
        tool_choice: "auto",
        stream: false,
      });
    } catch (err) {
      yield { type: "error", message: String(err) };
      return;
    }

    const choice = response.choices[0];
    const msg = choice.message;

    if (choice.finish_reason === "tool_calls" && msg.tool_calls?.length) {
      // Record assistant message with tool calls
      messages.push(msg as OpenAI.Chat.Completions.ChatCompletionMessageParam);

      // Execute each tool call
        for (const tc of msg.tool_calls as Array<{
          id: string;
          function: { name: string; arguments: string };
        }>) {
          const args = JSON.parse(tc.function.arguments || "{}") as Record<
            string,
            string
          >;

          yield {
            type: "tool_call",
            toolName: tc.function.name,
            toolInput: tc.function.arguments,
          };

          let result: string;
          try {
            result = await executeTool(tc.function.name, args, repoDir);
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
      // Final answer
      const content = msg.content ?? "";
      yield { type: "token", content };
      yield { type: "done" };
      return;
    }
  }

  yield {
    type: "token",
    content: "已达最大推理步数，请尝试更具体的问题。",
  };
  yield { type: "done" };
}
