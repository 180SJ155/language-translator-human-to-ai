import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, schedulerJobs} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";
import {resolveUserFromToken} from "@/lib/pat";
import {notifyTaskComplete} from "@/lib/notify/wecom";

interface CompleteBody {
  taskId: string;
  status: "done" | "failed";
  branch?: string;
  grade?: string;
  summary?: string;
  errorMessage?: string;
}

/**
 * POST /api/scheduler/complete
 *
 * Called by the scheduler after a task has been processed.
 * Requires a valid PAT; the task must be assigned to the token's user.
 * Finds the latest scheduler_job for the task and updates it, then routes a
 * precise notification to the assignee via the central notification center.
 */
export async function POST(request: Request) {
  const user = await resolveUserFromToken(request);
  if (!user) {
    return NextResponse.json(
      {error: "Unauthorized: valid Bearer token required"},
      {status: 401},
    );
  }

  let body: CompleteBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "Invalid JSON"}, {status: 400});
  }

  const {taskId, status, branch, grade, summary, errorMessage} = body;

  if (!taskId || !status) {
    return NextResponse.json(
      {error: "taskId and status are required"},
      {status: 400},
    );
  }

  if (!["done", "failed"].includes(status)) {
    return NextResponse.json(
      {error: "status must be 'done' or 'failed'"},
      {status: 400},
    );
  }

  // Verify the task belongs to the token's user (prevent cross-user writes)
  const [task] = await db
    .select({id: tasks.id, title: tasks.title, assigneeId: tasks.assigneeId})
    .from(tasks)
    .where(eq(tasks.id, taskId))
    .limit(1);

  if (!task) {
    return NextResponse.json({error: "Task not found"}, {status: 404});
  }

  if (task.assigneeId && task.assigneeId !== user.id) {
    return NextResponse.json(
      {error: "Forbidden: task is assigned to another user"},
      {status: 403},
    );
  }

  // Find the latest scheduler_job for this task
  const [latestJob] = await db
    .select({id: schedulerJobs.id})
    .from(schedulerJobs)
    .where(eq(schedulerJobs.taskId, taskId))
    .orderBy(desc(schedulerJobs.createdAt))
    .limit(1);

  if (latestJob) {
    await db
      .update(schedulerJobs)
      .set({
        status,
        branchName: branch ?? null,
        reviewGrade: grade ?? null,
        resultSummary: summary ?? null,
        errorMessage: errorMessage ?? null,
        finishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(schedulerJobs.id, latestJob.id));
  }

  // Update task status and branch
  if (status === "done") {
    await db
      .update(tasks)
      .set({
        status: "ai_completed",
        branchName: branch ?? null,
      })
      .where(eq(tasks.id, taskId));
  } else {
    // On failure, reset to pending so it can be retried
    await db
      .update(tasks)
      .set({status: "pending"})
      .where(eq(tasks.id, taskId));
  }

  // Central notification: route the result precisely to the assignee.
  // Never let notification failures break the callback.
  try {
    await notifyTaskComplete({
      taskId,
      taskTitle: task.title,
      status,
      branch,
      grade,
      summary,
      errorMessage,
    });
  } catch (err) {
    console.warn("[complete] notification dispatch failed:", err);
  }

  return NextResponse.json({ok: true, taskId, status});
}
