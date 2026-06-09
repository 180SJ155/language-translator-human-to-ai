import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {schedulerJobs} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";

/**
 * GET /api/scheduler/jobs/history?taskId=xxx
 *
 * Returns all scheduler_job records for a given task,
 * ordered by createdAt descending (latest first).
 */
export async function GET(request: Request) {
  const {searchParams} = new URL(request.url);
  const taskId = searchParams.get("taskId");

  if (!taskId) {
    return NextResponse.json(
      {error: "taskId is required"},
      {status: 400},
    );
  }

  const jobs = await db
    .select()
    .from(schedulerJobs)
    .where(eq(schedulerJobs.taskId, taskId))
    .orderBy(desc(schedulerJobs.createdAt));

  return NextResponse.json({jobs});
}
