import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, outputs, requirements} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

// GET /api/tasks/[id] — single task with full context
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      cursorInstruction: tasks.cursorInstruction,
      acceptanceCriteria: tasks.acceptanceCriteria,
      status: tasks.status,
      orderIndex: tasks.orderIndex,
      projectId: tasks.projectId,
      projectName: projects.name,
      requirementId: outputs.requirementId,
      requirementTitle: requirements.title,
      createdAt: tasks.createdAt,
    })
    .from(tasks)
    .leftJoin(projects, eq(tasks.projectId, projects.id))
    .leftJoin(outputs, eq(tasks.outputId, outputs.id))
    .leftJoin(requirements, eq(outputs.requirementId, requirements.id))
    .where(eq(tasks.id, id));

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json(row);
}

// PATCH /api/tasks/[id] — update task status or acceptanceCriteria
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {status, orderIndex, acceptanceCriteria} = body;

  const updates: Record<string, unknown> = {};
  if (status !== undefined) updates.status = status;
  if (orderIndex !== undefined) updates.orderIndex = orderIndex;
  if (acceptanceCriteria !== undefined)
    updates.acceptanceCriteria = acceptanceCriteria;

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
