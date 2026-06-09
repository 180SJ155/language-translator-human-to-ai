import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, schedulerJobs} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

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
 * Updates or creates the scheduler_jobs record and updates
 * the task status / branch info accordingly.
 */
export async function POST(request: Request) {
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

  // Upsert scheduler_jobs
  await db
    .insert(schedulerJobs)
    .values({
      taskId,
      status,
      branchName: branch ?? null,
      reviewGrade: grade ?? null,
      resultSummary: summary ?? null,
      errorMessage: errorMessage ?? null,
      finishedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schedulerJobs.taskId,
      set: {
        status,
        branchName: branch ?? null,
        reviewGrade: grade ?? null,
        resultSummary: summary ?? null,
        errorMessage: errorMessage ?? null,
        finishedAt: new Date(),
        updatedAt: new Date(),
      },
    });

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

  return NextResponse.json({ok: true, taskId, status});
}
