import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {knowledgeEntries, knowledgeEmbeddings} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

// GET /api/knowledge/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const [entry] = await db
    .select()
    .from(knowledgeEntries)
    .where(eq(knowledgeEntries.id, id));

  if (!entry) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const chunks = await db
    .select({
      chunkIndex: knowledgeEmbeddings.chunkIndex,
      chunkText: knowledgeEmbeddings.chunkText,
      modelVersion: knowledgeEmbeddings.modelVersion,
    })
    .from(knowledgeEmbeddings)
    .where(eq(knowledgeEmbeddings.entryId, id));

  return NextResponse.json({...entry, chunks});
}

// PATCH /api/knowledge/[id]
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();

  const [existing] = await db
    .select()
    .from(knowledgeEntries)
    .where(eq(knowledgeEntries.id, id));

  if (!existing) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const updates: Record<string, unknown> = {updatedAt: new Date()};
  if (body.title) updates.title = body.title.trim();
  if (body.content) updates.content = body.content.trim();
  if (body.sourceType) updates.sourceType = body.sourceType;
  if (body.sourceRef !== undefined) updates.sourceRef = body.sourceRef;

  await db
    .update(knowledgeEntries)
    .set(updates)
    .where(eq(knowledgeEntries.id, id));

  // If content changed, re-index embeddings
  if (body.content && body.content.trim() !== existing.content) {
    // Delete old embeddings
    await db
      .delete(knowledgeEmbeddings)
      .where(eq(knowledgeEmbeddings.entryId, id));

    // Mark as pending and re-index async
    await db
      .update(knowledgeEntries)
      .set({embeddingStatus: "pending"})
      .where(eq(knowledgeEntries.id, id));

    const {indexKnowledgeEntry} = await import("@/lib/knowledge/retriever");
    // Re-index: we create a new entry and transfer it
    // Actually, let's just re-embed the chunks inline
    const {chunkText} = await import("@/lib/knowledge/chunker");
    const {generateEmbeddings} = await import("@/lib/ai/embedding");

    const chunks = chunkText(body.content.trim(), "markdown");
    if (chunks.length > 0) {
      try {
        const embeddings = await generateEmbeddings(
          chunks.map((c) => c.text),
        );
        const modelVersion =
          process.env.EMBEDDING_MODEL || "text-embedding-v3";

        await db.insert(knowledgeEmbeddings).values(
          chunks.map((chunk, i) => ({
            entryId: id,
            chunkIndex: chunk.index,
            chunkText: chunk.text,
            embedding: embeddings[i]!,
            modelVersion,
          })),
        );

        await db
          .update(knowledgeEntries)
          .set({embeddingStatus: "done"})
          .where(eq(knowledgeEntries.id, id));
      } catch (err) {
        console.error("[knowledge PATCH] re-embedding failed:", err);
        await db
          .update(knowledgeEntries)
          .set({embeddingStatus: "error"})
          .where(eq(knowledgeEntries.id, id));
      }
    }
  }

  const [updated] = await db
    .select()
    .from(knowledgeEntries)
    .where(eq(knowledgeEntries.id, id));

  return NextResponse.json(updated);
}

// DELETE /api/knowledge/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  await db
    .delete(knowledgeEmbeddings)
    .where(eq(knowledgeEmbeddings.entryId, id));

  const result = await db
    .delete(knowledgeEntries)
    .where(eq(knowledgeEntries.id, id))
    .returning();

  if (result.length === 0) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  return NextResponse.json({deleted: true});
}
