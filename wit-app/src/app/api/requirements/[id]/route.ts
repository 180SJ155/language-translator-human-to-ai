import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

// GET /api/requirements/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));
  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json(row);
}

// PATCH /api/requirements/[id]
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {title, rawText, status} = body;

  const updates: Record<string, unknown> = {updatedAt: new Date()};
  if (title !== undefined) updates.title = title;
  if (rawText !== undefined) updates.rawText = rawText;
  if (status !== undefined) updates.status = status;

  const [row] = await db
    .update(requirements)
    .set(updates)
    .where(eq(requirements.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json(row);
}

// DELETE /api/requirements/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db
    .delete(requirements)
    .where(eq(requirements.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json({deleted: true});
}
