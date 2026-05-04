import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

// PATCH /api/tasks/[id] — update task status
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {status, orderIndex} = body;

  const updates: Record<string, unknown> = {};
  if (status !== undefined) updates.status = status;
  if (orderIndex !== undefined) updates.orderIndex = orderIndex;

  const [row] = await db
    .update(tasks)
    .set(updates)
    .where(eq(tasks.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json(row);
}

// DELETE /api/tasks/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db.delete(tasks).where(eq(tasks.id, id)).returning();
  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json({success: true});
}
