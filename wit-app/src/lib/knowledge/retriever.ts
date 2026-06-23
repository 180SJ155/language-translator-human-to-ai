/**
 * Knowledge base hybrid retrieval service.
 * Combines vector similarity search (pgvector) with keyword search (ILIKE),
 * merged via Reciprocal Rank Fusion (RRF).
 */

import {db} from "@/lib/db";
import {knowledgeEntries, knowledgeEmbeddings} from "@/lib/db/schema";
import type {NewKnowledgeEntry} from "@/lib/db/schema";
import {eq, and, sql, ilike, or, desc} from "drizzle-orm";
import {generateEmbedding, generateEmbeddings} from "@/lib/ai/embedding";
import {chunkText, detectContentType} from "./chunker";
import type {ContentType} from "./chunker";
import {extractKeywords} from "@/lib/repo/code-context";

// ── Indexing ──────────────────────────────────────────

export interface IndexEntryOptions {
  projectId: string;
  title: string;
  content: string;
  sourceType: NewKnowledgeEntry["sourceType"];
  sourceRef?: string;
  metadata?: Record<string, unknown>;
  contentType?: ContentType;
}

/**
 * Index a knowledge entry: create the entry, chunk the content,
 * generate embeddings, and store everything.
 * Designed to be called asynchronously (fire-and-forget from upload handlers).
 */
export async function indexKnowledgeEntry(
  opts: IndexEntryOptions,
): Promise<string> {
  const contentType = opts.contentType ?? detectContentType();

  // 1. Create the knowledge entry
  const [entry] = await db
    .insert(knowledgeEntries)
    .values({
      projectId: opts.projectId,
      title: opts.title,
      content: opts.content,
      sourceType: opts.sourceType,
      sourceRef: opts.sourceRef ?? null,
      metadata: opts.metadata ?? {},
      embeddingStatus: "pending",
    })
    .returning();

  const entryId = entry!.id;

  // 2. Chunk the content
  const chunks = chunkText(opts.content, contentType);

  if (chunks.length === 0) {
    await db
      .update(knowledgeEntries)
      .set({embeddingStatus: "done", updatedAt: new Date()})
      .where(eq(knowledgeEntries.id, entryId));
    return entryId;
  }

  // 3. Generate embeddings
  try {
    const embeddings = await generateEmbeddings(chunks.map((c) => c.text));
    const modelVersion = process.env.EMBEDDING_MODEL || "text-embedding-v3";

    // 4. Store chunks + embeddings
    await db.insert(knowledgeEmbeddings).values(
      chunks.map((chunk, i) => ({
        entryId,
        chunkIndex: chunk.index,
        chunkText: chunk.text,
        embedding: embeddings[i]!,
        modelVersion,
      })),
    );

    // 5. Mark entry as done
    await db
      .update(knowledgeEntries)
      .set({embeddingStatus: "done", updatedAt: new Date()})
      .where(eq(knowledgeEntries.id, entryId));
  } catch (err) {
    console.error("[knowledge] embedding generation failed:", err);
    await db
      .update(knowledgeEntries)
      .set({embeddingStatus: "error", updatedAt: new Date()})
      .where(eq(knowledgeEntries.id, entryId));
  }

  return entryId;
}

// ── Search ────────────────────────────────────────────

export interface SearchResult {
  entryId: string;
  title: string;
  chunkText: string;
  sourceType: string;
  sourceRef: string | null;
  score: number;
}

export interface SearchOptions {
  topK?: number;
  maxChars?: number;
}

/**
 * Hybrid search: vector similarity + keyword matching, merged with RRF.
 * Returns top-K most relevant knowledge chunks for the given query.
 */
export async function searchKnowledge(
  query: string,
  projectId: string,
  options?: SearchOptions,
): Promise<{results: SearchResult[]; formattedContext: string}> {
  const topK = options?.topK ?? 8;
  const maxChars = options?.maxChars ?? 8000;

  // Run vector and keyword searches in parallel
  const [vectorResults, keywordResults] = await Promise.all([
    vectorSearch(query, projectId, topK * 2),
    keywordSearch(query, projectId, topK * 2),
  ]);

  // RRF fusion
  const K = 60; // RRF constant
  const scoreMap = new Map<string, {result: SearchResult; rrf: number}>();

  vectorResults.forEach((r, rank) => {
    const key = `${r.entryId}:${r.chunkText.slice(0, 50)}`;
    const existing = scoreMap.get(key);
    const rrfScore = 1 / (K + rank + 1);
    if (existing) {
      existing.rrf += rrfScore;
    } else {
      scoreMap.set(key, {result: r, rrf: rrfScore});
    }
  });

  keywordResults.forEach((r, rank) => {
    const key = `${r.entryId}:${r.chunkText.slice(0, 50)}`;
    const existing = scoreMap.get(key);
    const rrfScore = 1 / (K + rank + 1);
    if (existing) {
      existing.rrf += rrfScore;
    } else {
      scoreMap.set(key, {result: r, rrf: rrfScore});
    }
  });

  // Sort by RRF score and take top-K
  const merged = [...scoreMap.values()]
    .sort((a, b) => b.rrf - a.rrf)
    .slice(0, topK)
    .map((item) => ({...item.result, score: item.rrf}));

  // Format for prompt injection
  let totalChars = 0;
  const parts: string[] = [];
  for (const r of merged) {
    if (totalChars >= maxChars) break;
    const sourceLabel = r.sourceRef ? ` (来源: ${r.sourceRef})` : "";
    const line = `### [${r.sourceType}] ${r.title}${sourceLabel}\n${r.chunkText}`;
    if (totalChars + line.length > maxChars) {
      const remaining = maxChars - totalChars;
      parts.push(line.slice(0, remaining) + "\n... (截断)");
      totalChars = maxChars;
    } else {
      parts.push(line);
      totalChars += line.length;
    }
  }

  return {
    results: merged,
    formattedContext: parts.join("\n\n"),
  };
}

/**
 * Vector similarity search using pgvector cosine distance.
 */
async function vectorSearch(
  query: string,
  projectId: string,
  limit: number,
): Promise<SearchResult[]> {
  try {
    const queryEmbedding = await generateEmbedding(query);
    const vectorStr = `[${queryEmbedding.join(",")}]`;

    const rows = await db.execute(sql`
      SELECT
        ke.id AS entry_id,
        ke.title,
        ke.source_type,
        ke.source_ref,
        kemb.chunk_text,
        (kemb.embedding <=> ${vectorStr}::vector) AS distance
      FROM knowledge_embeddings kemb
      JOIN knowledge_entries ke ON ke.id = kemb.entry_id
      WHERE ke.project_id = ${projectId}
        AND ke.embedding_status = 'done'
      ORDER BY kemb.embedding <=> ${vectorStr}::vector
      LIMIT ${limit}
    `);

    return (rows as readonly Record<string, unknown>[]).map((row) => ({
      entryId: row.entry_id as string,
      title: row.title as string,
      chunkText: row.chunk_text as string,
      sourceType: row.source_type as string,
      sourceRef: row.source_ref as string | null,
      score: 1 - (row.distance as number),
    }));
  } catch (err) {
    console.warn("[knowledge] vector search failed:", err);
    return [];
  }
}

/**
 * Keyword-based search using PostgreSQL ILIKE on chunk_text and title.
 */
async function keywordSearch(
  query: string,
  projectId: string,
  limit: number,
): Promise<SearchResult[]> {
  try {
    const keywords = extractKeywords(query).slice(0, 10);
    if (keywords.length === 0) return [];

    const conditions = keywords.map(
      (kw) =>
        or(
          ilike(knowledgeEmbeddings.chunkText, `%${kw}%`),
          ilike(knowledgeEntries.title, `%${kw}%`),
        )!,
    );

    const rows = await db
      .select({
        entryId: knowledgeEntries.id,
        title: knowledgeEntries.title,
        chunkText: knowledgeEmbeddings.chunkText,
        sourceType: knowledgeEntries.sourceType,
        sourceRef: knowledgeEntries.sourceRef,
      })
      .from(knowledgeEmbeddings)
      .innerJoin(
        knowledgeEntries,
        eq(knowledgeEmbeddings.entryId, knowledgeEntries.id),
      )
      .where(
        and(
          eq(knowledgeEntries.projectId, projectId),
          eq(knowledgeEntries.embeddingStatus, "done"),
          or(...conditions),
        ),
      )
      .orderBy(desc(knowledgeEntries.updatedAt))
      .limit(limit);

    return rows.map((row) => ({
      entryId: row.entryId,
      title: row.title,
      chunkText: row.chunkText,
      sourceType: row.sourceType,
      sourceRef: row.sourceRef,
      score: 0,
    }));
  } catch (err) {
    console.warn("[knowledge] keyword search failed:", err);
    return [];
  }
}
