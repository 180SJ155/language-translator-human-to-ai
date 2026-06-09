import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, schedulerJobs} from "@/lib/db/schema";
import {eq, and, isNotNull, desc} from "drizzle-orm";

/**
 * GET /api/scheduler/pending
 *
 * Returns all tasks eligible for scheduling:
 * - Tasks with no scheduler_job at all
 * - Tasks whose latest scheduler_job status is "failed"
 */
export async function GET() {
  // 1. Get all pending tasks with cursorInstruction
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      cursorInstruction: tasks.cursorInstruction,
      projectId: projects.id,
      projectName: projects.name,
      repoUrl: projects.repoUrl,
      fileTree: projects.fileTree,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(tasks.status, "pending"),
        isNotNull(tasks.cursorInstruction),
      ),
    )
    .orderBy(tasks.createdAt);

  if (rows.length === 0) {
    return NextResponse.json({tasks: []});
  }

  // 2. Get the latest job for each task
  const taskIds = rows.map((r) => r.id);
  const allJobs = await db
    .select({
      taskId: schedulerJobs.taskId,
      status: schedulerJobs.status,
    })
    .from(schedulerJobs)
    .orderBy(desc(schedulerJobs.createdAt));

  // Build a map of latest job status per task
  const latestJobStatus = new Map<string, string>();
  for (const job of allJobs) {
    if (taskIds.includes(job.taskId) && !latestJobStatus.has(job.taskId)) {
      latestJobStatus.set(job.taskId, job.status);
    }
  }

  // 3. Filter: no job OR latest job is "failed"
  const eligible = rows.filter((row) => {
    const jobStatus = latestJobStatus.get(row.id);
    return !jobStatus || jobStatus === "failed";
  });

  const result = eligible.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    cursorInstruction: row.cursorInstruction,
    project: {
      id: row.projectId,
      name: row.projectName,
      repoUrl: row.repoUrl,
      fileTree: row.fileTree,
    },
  }));

  return NextResponse.json({tasks: result});
}
