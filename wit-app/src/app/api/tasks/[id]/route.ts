import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, outputs, requirements, schedulerJobs} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

// GET /api/tasks/[id] — single task with full context + scheduler job info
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
      testCases: tasks.testCases,
      status: tasks.status,
      agentRole: tasks.agentRole,
      branchName: tasks.branchName,
      orderIndex: tasks.orderIndex,
      projectId: tasks.projectId,
      projectName: projects.name,
      requirementId: outputs.requirementId,
      requirementTitle: requirements.title,
      specItemIds: tasks.specItemIds,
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

  // Fetch associated scheduler job (if any)
  const [job] = await db
    .select({
      id: schedulerJobs.id,
      status: schedulerJobs.status,
      branchName: schedulerJobs.branchName,
      reviewGrade: schedulerJobs.reviewGrade,
      resultSummary: schedulerJobs.resultSummary,
      errorMessage: schedulerJobs.errorMessage,
      attemptCount: schedulerJobs.attemptCount,
      startedAt: schedulerJobs.startedAt,
      finishedAt: schedulerJobs.finishedAt,
    })
    .from(schedulerJobs)
    .where(eq(schedulerJobs.taskId, id));

  return NextResponse.json({...row, schedulerJob: job ?? null});
}

// PATCH /api/tasks/[id] — update task status, branchName, or acceptanceCriteria
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {
    status,
    orderIndex,
    acceptanceCriteria,
    testCases,
    branchName,
    assigneeId,
    agentRole,
    specItemIds,
  } = body;

  const updates: Record<string, unknown> = {};
  if (status !== undefined) updates.status = status;
  if (orderIndex !== undefined) updates.orderIndex = orderIndex;
  if (acceptanceCriteria !== undefined)
    updates.acceptanceCriteria = acceptanceCriteria;
  if (testCases !== undefined) updates.testCases = testCases;
  if (specItemIds !== undefined) {
    updates.specItemIds = Array.isArray(specItemIds) ? specItemIds : [];
  }
  if (branchName !== undefined) updates.branchName = branchName;
  if (assigneeId !== undefined) updates.assigneeId = assigneeId || null;
  if (agentRole !== undefined) updates.agentRole = agentRole || null;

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
