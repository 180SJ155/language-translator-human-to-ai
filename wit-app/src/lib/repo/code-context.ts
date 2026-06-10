import path from "path";
import fs from "fs/promises";
import fg from "fast-glob";

const IGNORE_PATTERNS = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/.next/**",
  "**/__pycache__/**",
  "**/*.min.js",
  "**/*.min.css",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
  "**/package-lock.json",
  "**/*.map",
];

/** Chinese/English stop words to filter out when extracting keywords. */
const STOP_WORDS = new Set([
  // Chinese
  "的", "了", "在", "是", "我", "有", "和", "就", "不", "人", "都", "一", "一个",
  "上", "也", "很", "到", "说", "要", "去", "你", "会", "着", "没有", "看", "好",
  "自己", "这", "他", "她", "它", "们", "那", "些", "么", "什么", "怎么", "如何",
  "可以", "需要", "应该", "必须", "能够", "请", "帮", "让", "给", "把", "被",
  "功能", "需求", "实现", "开发", "设计", "添加", "修改", "删除", "更新", "创建",
  "管理", "系统", "用户", "页面", "数据", "信息", "列表", "详情", "操作",
  "应该", "希望", "想要", "支持", "提供", "包含", "显示", "展示", "处理",
  // English
  "the", "a", "an", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could",
  "should", "may", "might", "shall", "can", "need", "dare", "ought",
  "used", "to", "of", "in", "for", "on", "with", "at", "by", "from",
  "as", "into", "through", "during", "before", "after", "above", "below",
  "and", "but", "or", "nor", "not", "so", "yet", "both", "either",
  "i", "me", "my", "we", "our", "you", "your", "he", "him", "his",
  "she", "her", "it", "its", "they", "them", "their", "this", "that",
  "what", "which", "who", "whom", "when", "where", "why", "how",
  "all", "each", "every", "both", "few", "more", "most", "other",
  "some", "such", "no", "only", "same", "than", "too", "very",
  "just", "because", "if", "then", "else", "while", "about", "up",
  "out", "also", "there", "here", "any", "new", "add", "get", "set",
  "make", "want", "like", "use", "page", "feature",
]);

/**
 * Extract searchable keywords from a text (requirement / business summary).
 * Returns a deduplicated list of meaningful tokens (CamelCase split, snake_case split, etc.).
 */
export function extractKeywords(text: string): string[] {
  // CamelCase → snake_case: "UserService" → "user_service"
  const normalized = text.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();

  // Split on common delimiters
  const rawTokens = normalized.split(/[\s,，。.、！!？?：:；;（(）)\[\]{}【】《》""''\"\'\/\\|@#$%^&*+=~`<>]+/);

  const keywords: string[] = [];
  const seen = new Set<string>();

  for (const token of rawTokens) {
    // Also split snake_case and kebab-case into sub-tokens
    const subTokens = token.split(/[_\-]+/);
    for (const st of subTokens) {
      if (st.length < 2 || STOP_WORDS.has(st)) continue;
      if (!seen.has(st)) {
        seen.add(st);
        keywords.push(st);
      }
    }
    // Also keep the original combined token (e.g. "user_service")
    if (token.includes("_") || token.includes("-")) {
      if (token.length >= 3 && !seen.has(token)) {
        seen.add(token);
        keywords.push(token);
      }
    }
  }

  return keywords;
}

/**
 * Also extract domain-specific patterns that are likely to appear in code:
 * - API paths like /api/users
 * - File extensions or component names
 * - English words ≥ 3 chars
 */
export function extractCodePatterns(text: string): string[] {
  const patterns: string[] = [];

  // Extract API paths
  const apiPathRegex = /["'`]?(\/api\/[^\s"'`<>{}[\]]+)["'`]?/g;
  let match: RegExpExecArray | null;
  while ((match = apiPathRegex.exec(text)) !== null) {
    patterns.push(match[1]);
  }

  // Extract CamelCase identifiers (likely class/component names)
  const camelRegex = /\b([A-Z][a-z]+(?:[A-Z][a-z]+)+)\b/g;
  while ((match = camelRegex.exec(text)) !== null) {
    patterns.push(match[1]);
    // Also add the snake_case version
    patterns.push(match[1].replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase());
  }

  // Extract English words ≥ 4 chars (likely domain terms)
  const wordRegex = /\b([a-zA-Z]{4,})\b/g;
  while ((match = wordRegex.exec(text)) !== null) {
    const w = match[1].toLowerCase();
    if (!STOP_WORDS.has(w)) {
      patterns.push(w);
    }
  }

  return [...new Set(patterns)];
}

export interface CodeSnippet {
  filePath: string;
  lineStart: number;
  lineEnd: number;
  content: string;
}

export interface CodeContextResult {
  /** Formatted markdown text ready to inject into a prompt. */
  formattedContext: string;
  /** Raw snippets for programmatic use. */
  snippets: CodeSnippet[];
}

/**
 * Search the cloned repo for code relevant to the given text.
 *
 * Strategy:
 * 1. Extract keywords + code patterns from text
 * 2. Grep for each keyword in source files, collect matching file paths
 * 3. For each relevant file, read a snippet around the match
 * 4. Return formatted context for injection into AI prompts
 */
export async function retrieveCodeContext(
  text: string,
  repoDir: string,
  options?: {
    /** Max number of files to include in the result. Default: 10 */
    maxFiles?: number;
    /** Max total characters of the formatted context. Default: 12000 */
    maxTotalChars?: number;
  },
): Promise<CodeContextResult> {
  const maxFiles = options?.maxFiles ?? 10;
  const maxTotalChars = options?.maxTotalChars ?? 12_000;

  const keywords = extractKeywords(text);
  const codePatterns = extractCodePatterns(text);
  const allSearchTerms = [...new Set([...codePatterns, ...keywords.slice(0, 15)])];

  if (allSearchTerms.length === 0) {
    return {formattedContext: "", snippets: []};
  }

  // Get all source files
  const sourceFiles = await fg(
    "**/*.{ts,tsx,js,jsx,py,go,rs,java,rb,php,vue,svelte,prisma,sql}",
    {
      cwd: repoDir,
      ignore: IGNORE_PATTERNS,
      onlyFiles: true,
    },
  );

  // Score files by keyword matches
  const fileScores = new Map<string, number>();
  const fileMatches = new Map<string, Map<string, number[]>>(); // file → term → line numbers

  // Only search top terms to avoid too much I/O
  const searchTerms = allSearchTerms.slice(0, 20);

  const filesToSearch = sourceFiles.slice(0, 200);
  for (const file of filesToSearch) {
    try {
      const content = await fs.readFile(path.join(repoDir, file), "utf-8");
      const lines = content.split("\n");
      let score = 0;
      const matches = new Map<string, number[]>();

      for (const term of searchTerms) {
        const termLower = term.toLowerCase();
        const matchedLines: number[] = [];
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].toLowerCase().includes(termLower)) {
            matchedLines.push(i + 1); // 1-based
            score += term.includes("/") ? 5 : 1; // API paths get higher weight
          }
        }
        if (matchedLines.length > 0) {
          matches.set(term, matchedLines);
          fileMatches.set(file, matches);
        }
      }

      if (score > 0) {
        fileScores.set(file, score);
      }
    } catch {
      // skip unreadable files
    }
  }

  // Sort by score, take top N files
  const rankedFiles = [...fileScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxFiles)
    .map(([file]) => file);

  if (rankedFiles.length === 0) {
    return {formattedContext: "", snippets: []};
  }

  // Read snippets from top files
  const snippets: CodeSnippet[] = [];
  const parts: string[] = [];
  let totalChars = 0;

  for (const file of rankedFiles) {
    if (totalChars >= maxTotalChars) break;

    try {
      const abs = path.join(repoDir, file);
      const raw = await fs.readFile(abs, "utf-8");
      const lines = raw.split("\n");
      const matches = fileMatches.get(file);

      // Find the most relevant region
      let lineStart = 1;
      let lineEnd = Math.min(lines.length, 60);

      if (matches && matches.size > 0) {
        // Use the first matched line as center, read ±20 lines
        const allMatchedLines = [...matches.values()].flat();
        const centerLine = allMatchedLines[0]!;
        lineStart = Math.max(1, centerLine - 20);
        lineEnd = Math.min(lines.length, centerLine + 40);
      }

      const snippet = lines.slice(lineStart - 1, lineEnd).join("\n");
      const remaining = maxTotalChars - totalChars;
      const truncated = snippet.slice(0, Math.min(snippet.length, remaining));

      snippets.push({
        filePath: file,
        lineStart,
        lineEnd,
        content: truncated,
      });

      const hasMore = snippet.length > truncated.length || lineEnd < lines.length;
      parts.push(
        `### ${file} (lines ${lineStart}-${lineEnd}${hasMore ? ` of ${lines.length}` : ""})\n\`\`\`\n${truncated}${hasMore ? "\n... (truncated)" : ""}\n\`\`\``,
      );
      totalChars += truncated.length;
    } catch {
      // skip
    }
  }

  return {
    formattedContext: parts.join("\n\n"),
    snippets,
  };
}
