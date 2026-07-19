/**
 * 源码语义检索：优先在 code_chunks（pgvector）上做向量 + 关键词混合检索（RRF 融合），
 * 项目尚未建立源码索引时，回退到旧的关键词 grep（retrieveCodeContext）。
 *
 * 返回结构与 retrieveCodeContext 保持一致（formattedContext + snippets），
 * 便于 analyze / clarify / compile / agent 等调用方无缝切换。
 */

import {db} from "@/lib/db";
import {codeChunks} from "@/lib/db/schema";
import {and, eq, or, ilike, sql} from "drizzle-orm";
import {generateEmbedding} from "@/lib/ai/embedding";
import {
  extractKeywords,
  extractCodePatterns,
  retrieveCodeContext,
  type CodeContextResult,
} from "./code-context";

interface CodeChunkHit {
  id: string;
  filePath: string;
  language: string | null;
  symbolName: string | null;
  symbolKind: string;
  startLine: number;
  endLine: number;
  chunkText: string;
  score: number;
}

export interface SearchCodeOptions {
  /** 结果片段数上限，默认 8 */
  maxSnippets?: number;
  /** 格式化上下文总字符上限，默认 8000 */
  maxTotalChars?: number;
}

/**
 * 语义检索项目源码。若项目已建立 code_chunks 索引则走向量+关键词混合，
 * 否则回退到 repoDir 上的关键词 grep。
 */
export async function searchCode(
  query: string,
  opts: {projectId: string; repoDir?: string | null} & SearchCodeOptions,
): Promise<CodeContextResult> {
  const maxSnippets = opts.maxSnippets ?? 8;
  const maxTotalChars = opts.maxTotalChars ?? 8_000;

  const hits = await hybridChunkSearch(query, opts.projectId, maxSnippets);

  if (hits.length === 0) {
    // 无语义索引或未命中 → 回退关键词 grep
    if (opts.repoDir) {
      return retrieveCodeContext(query, opts.repoDir, {
        maxFiles: maxSnippets,
        maxTotalChars,
      });
    }
    return {formattedContext: "", snippets: []};
  }

  let totalChars = 0;
  const parts: string[] = [];
  const snippets = hits.map((h) => ({
    filePath: h.filePath,
    lineStart: h.startLine,
    lineEnd: h.endLine,
    content: h.chunkText,
  }));

  for (const h of hits) {
    if (totalChars >= maxTotalChars) break;
    const symbolLabel = h.symbolName ? ` · ${h.symbolKind} ${h.symbolName}` : "";
    const header = `### ${h.filePath} (行 ${h.startLine}-${h.endLine}${symbolLabel})`;
    const fence = h.language ?? "";
    let body = h.chunkText;
    const line = `${header}\n\`\`\`${fence}\n${body}\n\`\`\``;
    if (totalChars + line.length > maxTotalChars) {
      const remaining = maxTotalChars - totalChars - header.length - 12;
      if (remaining > 100) {
        body = body.slice(0, remaining) + "\n... (截断)";
        parts.push(`${header}\n\`\`\`${fence}\n${body}\n\`\`\``);
      }
      totalChars = maxTotalChars;
      break;
    }
    parts.push(line);
    totalChars += line.length;
  }

  return {formattedContext: parts.join("\n\n"), snippets};
}

/** 供 Agent 的 semantic_search 工具直接调用，返回原始命中列表。 */
export async function semanticCodeSearch(
  query: string,
  projectId: string,
  limit = 8,
): Promise<CodeChunkHit[]> {
  return hybridChunkSearch(query, projectId, limit);
}

async function hybridChunkSearch(
  query: string,
  projectId: string,
  topK: number,
): Promise<CodeChunkHit[]> {
  const [vectorHits, keywordHits] = await Promise.all([
    vectorChunkSearch(query, projectId, topK * 2),
    keywordChunkSearch(query, projectId, topK * 2),
  ]);

  const K = 60;
  const scoreMap = new Map<string, {hit: CodeChunkHit; rrf: number}>();

  vectorHits.forEach((h, rank) => {
    const rrf = 1 / (K + rank + 1);
    const existing = scoreMap.get(h.id);
    if (existing) existing.rrf += rrf;
    else scoreMap.set(h.id, {hit: h, rrf});
  });
  keywordHits.forEach((h, rank) => {
    const rrf = 1 / (K + rank + 1);
    const existing = scoreMap.get(h.id);
    if (existing) existing.rrf += rrf;
    else scoreMap.set(h.id, {hit: h, rrf});
  });

  return [...scoreMap.values()]
    .sort((a, b) => b.rrf - a.rrf)
    .slice(0, topK)
    .map((item) => ({...item.hit, score: item.rrf}));
}

async function vectorChunkSearch(
  query: string,
  projectId: string,
  limit: number,
): Promise<CodeChunkHit[]> {
  try {
    const embedding = await generateEmbedding(query);
    const vectorStr = `[${embedding.join(",")}]`;
    const rows = await db.execute(sql`
      SELECT id, file_path, language, symbol_name, symbol_kind,
             start_line, end_line, chunk_text,
             (embedding <=> ${vectorStr}::vector) AS distance
      FROM code_chunks
      WHERE project_id = ${projectId}
      ORDER BY embedding <=> ${vectorStr}::vector
      LIMIT ${limit}
    `);
    return (rows as readonly Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      filePath: r.file_path as string,
      language: r.language as string | null,
      symbolName: r.symbol_name as string | null,
      symbolKind: r.symbol_kind as string,
      startLine: r.start_line as number,
      endLine: r.end_line as number,
      chunkText: r.chunk_text as string,
      score: 1 - (r.distance as number),
    }));
  } catch (err) {
    console.warn("[code-search] vector search failed:", err);
    return [];
  }
}

async function keywordChunkSearch(
  query: string,
  projectId: string,
  limit: number,
): Promise<CodeChunkHit[]> {
  try {
    const terms = [
      ...new Set([
        ...extractCodePatterns(query),
        ...extractKeywords(query).slice(0, 10),
      ]),
    ].slice(0, 15);
    if (terms.length === 0) return [];

    const conditions = terms.map(
      (kw) =>
        or(
          ilike(codeChunks.chunkText, `%${kw}%`),
          ilike(codeChunks.symbolName, `%${kw}%`),
          ilike(codeChunks.filePath, `%${kw}%`),
        )!,
    );

    const rows = await db
      .select({
        id: codeChunks.id,
        filePath: codeChunks.filePath,
        language: codeChunks.language,
        symbolName: codeChunks.symbolName,
        symbolKind: codeChunks.symbolKind,
        startLine: codeChunks.startLine,
        endLine: codeChunks.endLine,
        chunkText: codeChunks.chunkText,
      })
      .from(codeChunks)
      .where(and(eq(codeChunks.projectId, projectId), or(...conditions)))
      .limit(limit);

    return rows.map((r) => ({
      ...r,
      symbolKind: r.symbolKind ?? "block",
      score: 0,
    }));
  } catch (err) {
    console.warn("[code-search] keyword search failed:", err);
    return [];
  }
}
