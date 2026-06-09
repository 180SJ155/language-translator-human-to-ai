import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {schedulerJobs, tasks} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";

/**
 * POST /api/scheduler/stop
 *
 * Manually stop a running task.
 * Finds the latest active job, marks it as failed, and resets the task to pending.
 *
 * Body: { taskId: string }
 */
export async function POST(request: Request) {
  const body = await request.json();
  const {taskId} = body;

  if (!taskId) {
    return NextResponse.json({error: "taskId is required"}, {status: 400});
  }

  // Find the latest job for this task
  const [latestJob] = await db
    .select()
    .from(schedulerJobs)
    .where(eq(schedulerJobs.taskId, taskId))
    .orderBy(desc(schedulerJobs.createdAt))
    .limit(1);

  if (!latestJob) {
    return NextResponse.json({error: "未找到调度记录"}, {status: 404});
  }

  const activeStatuses = ["pending", "planning", "executing", "reviewing"];
  if (!activeStatuses.includes(latestJob.status)) {
    return NextResponse.json({error: `任务当前状态为 ${latestJob.status}，无法停止`}, {status: 400});
  }

  // Mark job as failed
  await db
    .update(schedulerJobs)
    .set({
      status: "failed",
      errorMessage: "人工停止",
      finishedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(schedulerJobs.id, latestJob.id));

  // Reset task to pending
  await db
    .update(tasks)
    .set({status: "pending"})
    .where(eq(tasks.id, taskId));

  return NextResponse.json({ok: true, jobId: latestJob.id});
}
