import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {schedulerJobs, tasks} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";

/**
 * POST /api/scheduler/jobs
 *
 * Create a new scheduler job for a task.
 * Each call creates a fresh record (1:N model).
 */
export async function POST(request: Request) {
  const body = await request.json();
  const {taskId, branchName} = body;

  if (!taskId || !branchName) {
    return NextResponse.json(
      {error: "taskId and branchName are required"},
      {status: 400},
    );
  }

  // Mark task as in_progress
  await db
    .update(tasks)
    .set({status: "in_progress"})
    .where(eq(tasks.id, taskId));

  // Pure INSERT — always creates a new record
  const [row] = await db
    .insert(schedulerJobs)
    .values({
      taskId,
      branchName,
      status: "pending",
      startedAt: new Date(),
      attemptCount: 0,
    })
    .returning();

  return NextResponse.json(row);
}

/**
 * GET /api/scheduler/jobs?taskId=xxx
 *
 * List jobs, optionally filtered by taskId.
 */
export async function GET(request: Request) {
  const {searchParams} = new URL(request.url);
  const taskId = searchParams.get("taskId");

  const query = db.select().from(schedulerJobs).orderBy(desc(schedulerJobs.createdAt));
  const rows = taskId
    ? await query.where(eq(schedulerJobs.taskId, taskId))
    : await query;

  return NextResponse.json(rows);
}
