import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {specItems} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

/**
 * GET /api/requirements/[id]/spec-items
 * Return all spec_items (any status) for the requirement.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const items = await db
    .select()
    .from(specItems)
    .where(eq(specItems.requirementId, id));
  return NextResponse.json({items});
}

/**
 * PATCH /api/requirements/[id]/spec-items
 * Bulk update spec_items (e.g., human edits to AI-extracted items).
 * Body: { items: [{ id, title?, description?, acceptanceCriteria?, status? }] }
 */
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = (await request.json()) as {
    items: Array<{
      id: string;
      title?: string;
      description?: string;
      acceptanceCriteria?: string[];
      status?: "active" | "superseded" | "dropped";
    }>;
  };

  if (!Array.isArray(body.items)) {
    return NextResponse.json({error: "items must be an array"}, {status: 400});
  }

  let updated = 0;
  for (const item of body.items) {
    const patch: Record<string, unknown> = {updatedAt: new Date()};
    if (item.title !== undefined) patch.title = item.title;
    if (item.description !== undefined) patch.description = item.description;
    if (item.acceptanceCriteria !== undefined) {
      patch.acceptanceCriteria = item.acceptanceCriteria;
    }
    if (item.status !== undefined) patch.status = item.status;

    await db
      .update(specItems)
      .set(patch)
      .where(eq(specItems.id, item.id));

    updated += 1;
  }

  return NextResponse.json({updated, requirementId: id});
}
