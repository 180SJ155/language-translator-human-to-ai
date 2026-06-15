import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {knowledgeEntries, knowledgeEmbeddings} from "@/lib/db/schema";
import {eq, desc, and, ilike, sql, inArray} from "drizzle-orm";

// GET /api/knowledge?projectId=xxx&sourceType=xxx&q=xxx
export async function GET(request: Request) {
  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  const sourceType = searchParams.get("sourceType");
  const q = searchParams.get("q");

  if (!projectId) {
    return NextResponse.json(
      {error: "projectId is required"},
      {status: 400},
    );
  }

  const conditions = [eq(knowledgeEntries.projectId, projectId)];

  if (sourceType) {
    conditions.push(
      eq(knowledgeEntries.sourceType, sourceType as typeof knowledgeEntries.sourceType.enumValues[number]),
    );
  }

  if (q) {
    conditions.push(
      ilike(knowledgeEntries.title, `%${q}%`),
    );
  }

  const rows = await db
    .select({
      id: knowledgeEntries.id,
      title: knowledgeEntries.title,
      content: knowledgeEntries.content,
      sourceType: knowledgeEntries.sourceType,
      sourceRef: knowledgeEntries.sourceRef,
      embeddingStatus: knowledgeEntries.embeddingStatus,
      createdAt: knowledgeEntries.createdAt,
      updatedAt: knowledgeEntries.updatedAt,
    })
    .from(knowledgeEntries)
    .where(and(...conditions))
    .orderBy(desc(knowledgeEntries.updatedAt))
    .limit(100);

  return NextResponse.json(rows);
}

// POST /api/knowledge — manually create a knowledge entry
export async function POST(request: Request) {
  const body = await request.json();
  const {projectId, title, content, sourceType} = body;

  if (!projectId || !title || !content || !sourceType) {
    return NextResponse.json(
      {error: "projectId, title, content, sourceType are required"},
      {status: 400},
    );
  }

  const {indexKnowledgeEntry} = await import("@/lib/knowledge/retriever");

  const entryId = await indexKnowledgeEntry({
    projectId,
    title: title.trim(),
    content: content.trim(),
    sourceType,
    sourceRef: body.sourceRef ?? null,
    metadata: body.metadata ?? {},
    contentType: "markdown",
  });

  const [entry] = await db
    .select()
    .from(knowledgeEntries)
    .where(eq(knowledgeEntries.id, entryId));

  return NextResponse.json(entry, {status: 201});
}

// DELETE /api/knowledge — bulk delete
export async function DELETE(request: Request) {
  const body = await request.json();
  const {ids} = body as {ids: string[]};

  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json({error: "ids array is required"}, {status: 400});
  }

  // Delete embeddings first (cascade should handle it, but be explicit)
  await db
    .delete(knowledgeEmbeddings)
    .where(inArray(knowledgeEmbeddings.entryId, ids));

  await db
    .delete(knowledgeEntries)
    .where(inArray(knowledgeEntries.id, ids));

  return NextResponse.json({deleted: ids.length});
}
