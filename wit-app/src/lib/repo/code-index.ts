/**
 * 源码语义索引：把仓库源码切成符号级 chunk，向量化后写入 code_chunks 表。
 *
 * 与知识库（knowledge_entries）互补：knowledge 存的是需求/文档/报告摘要，
 * code_chunks 存的是**真实源代码**，供「代码问答」与「需求分析」做语义检索，
 * 取代此前只扫前 200 文件的关键词 grep。
 *
 * 索引以项目为单位整体重建（换 commit 时先清后写），保证检索到的都是当前版本。
 */

import path from "path";
import fs from "fs/promises";
import fg from "fast-glob";
import {db} from "@/lib/db";
import {codeChunks} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {generateEmbeddings} from "@/lib/ai/embedding";
import {chunkSourceFile, detectLanguage} from "./code-chunker";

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
  "**/*.d.ts",
];

const SOURCE_GLOB =
  "**/*.{ts,tsx,js,jsx,mjs,cjs,py,go,rs,java,rb,php,cs,cpp,cc,cxx,c,h,hpp,kt,swift,scala,lua,vue}";

// 有界控制，避免超大仓库把 embedding 额度/时间打爆
const MAX_FILES = 600;
const MAX_CHUNKS = 2000;
const EMBED_BATCH = 20;

export interface CodeIndexProgress {
  phase: "scanning" | "chunking" | "embedding" | "storing" | "done";
  message: string;
  current?: number;
  total?: number;
}

export interface CodeIndexResult {
  fileCount: number;
  chunkCount: number;
  skipped: boolean;
}

/**
 * 为某次仓库分析构建源码语义索引。
 * @param onProgress 进度回调（供 SSE 转发给前端）
 */
export async function indexRepoCode(
  projectId: string,
  analysisId: string | null,
  repoDir: string,
  onProgress?: (p: CodeIndexProgress) => void,
): Promise<CodeIndexResult> {
  onProgress?.({phase: "scanning", message: "扫描源代码文件"});

  const files = await fg(SOURCE_GLOB, {
    cwd: repoDir,
    ignore: IGNORE_PATTERNS,
    onlyFiles: true,
    followSymbolicLinks: false,
  });

  const targetFiles = files.slice(0, MAX_FILES);

  // 1) 切块
  interface PendingChunk {
    filePath: string;
    language: string | null;
    symbolName: string | null;
    symbolKind: string;
    startLine: number;
    endLine: number;
    chunkText: string;
  }
  const pending: PendingChunk[] = [];

  for (let i = 0; i < targetFiles.length; i++) {
    if (pending.length >= MAX_CHUNKS) break;
    const file = targetFiles[i]!.replace(/\\/g, "/");
    onProgress?.({
      phase: "chunking",
      message: `解析代码符号 (${i + 1}/${targetFiles.length})`,
      current: i + 1,
      total: targetFiles.length,
    });
    try {
      const raw = await fs.readFile(path.join(repoDir, file), "utf-8");
      const symbols = await chunkSourceFile(file, raw);
      const language = detectLanguage(file);
      for (const s of symbols) {
        if (pending.length >= MAX_CHUNKS) break;
        pending.push({
          filePath: file,
          language,
          symbolName: s.symbolName,
          symbolKind: s.symbolKind,
          startLine: s.startLine,
          endLine: s.endLine,
          chunkText: s.text,
        });
      }
    } catch {
      // skip unreadable file
    }
  }

  if (pending.length === 0) {
    return {fileCount: targetFiles.length, chunkCount: 0, skipped: true};
  }

  // 2) 向量化（embedding 输入用「路径+符号+代码」增强语义召回）
  const modelVersion = process.env.EMBEDDING_MODEL || "text-embedding-v3";
  const embeddings: number[][] = [];
  try {
    for (let i = 0; i < pending.length; i += EMBED_BATCH) {
      const batch = pending.slice(i, i + EMBED_BATCH);
      onProgress?.({
        phase: "embedding",
        message: `生成向量 (${Math.min(i + EMBED_BATCH, pending.length)}/${pending.length})`,
        current: Math.min(i + EMBED_BATCH, pending.length),
        total: pending.length,
      });
      const inputs = batch.map(
        (c) =>
          `${c.filePath}${c.symbolName ? ` :: ${c.symbolName}` : ""}\n${c.chunkText}`,
      );
      const vecs = await generateEmbeddings(inputs);
      embeddings.push(...vecs);
    }
  } catch (err) {
    console.error("[code-index] embedding failed:", err);
    return {fileCount: targetFiles.length, chunkCount: 0, skipped: true};
  }

  // 3) 落库：先清后写（按项目整体重建）
  onProgress?.({phase: "storing", message: "写入索引"});
  await db.delete(codeChunks).where(eq(codeChunks.projectId, projectId));

  const rows = pending.map((c, i) => ({
    projectId,
    analysisId,
    filePath: c.filePath,
    language: c.language,
    symbolName: c.symbolName,
    symbolKind: c.symbolKind,
    startLine: c.startLine,
    endLine: c.endLine,
    chunkText: c.chunkText,
    embedding: embeddings[i]!,
    modelVersion,
  }));

  // 分批插入，规避单条 SQL 参数过多
  const INSERT_BATCH = 200;
  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    await db.insert(codeChunks).values(rows.slice(i, i + INSERT_BATCH));
  }

  onProgress?.({phase: "done", message: "代码索引完成"});
  return {
    fileCount: targetFiles.length,
    chunkCount: rows.length,
    skipped: false,
  };
}

/** 项目是否已建立源码语义索引。 */
export async function hasCodeIndex(projectId: string): Promise<boolean> {
  const [row] = await db
    .select({id: codeChunks.id})
    .from(codeChunks)
    .where(eq(codeChunks.projectId, projectId))
    .limit(1);
  return !!row;
}
