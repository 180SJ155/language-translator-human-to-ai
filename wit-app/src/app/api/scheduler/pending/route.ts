import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, schedulerJobs} from "@/lib/db/schema";
import {eq, and, isNotNull, desc} from "drizzle-orm";

/**
 * GET /api/scheduler/pending
 *
 * Returns tasks eligible for scheduling:
 * 1. Tasks with no scheduler_job (never executed)
 * 2. Tasks whose latest scheduler_job is "pending" (queued via UI "重新执行")
 *
 * Failed tasks are NOT automatically re-queued.
 */
export async function GET() {
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      cursorInstruction: tasks.cursorInstruction,
      acceptanceCriteria: tasks.acceptanceCriteria,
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

  const taskIds = rows.map((r) => r.id);
  const allJobs = await db
    .select({
      taskId: schedulerJobs.taskId,
      status: schedulerJobs.status,
    })
    .from(schedulerJobs)
    .orderBy(desc(schedulerJobs.createdAt));

  // Build map: taskId → latest job status
  const latestJobStatus = new Map<string, string>();
  for (const job of allJobs) {
    if (taskIds.includes(job.taskId) && !latestJobStatus.has(job.taskId)) {
      latestJobStatus.set(job.taskId, job.status);
    }
  }

  // Eligible: no job at all, OR latest job is "pending" (queued by UI)
  const eligible = rows.filter((row) => {
    const jobStatus = latestJobStatus.get(row.id);
    return !jobStatus || jobStatus === "pending";
  });

  const result = eligible.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    cursorInstruction: row.cursorInstruction,
    acceptanceCriteria: row.acceptanceCriteria,
    project: {
      id: row.projectId,
      name: row.projectName,
      repoUrl: row.repoUrl,
      fileTree: row.fileTree,
    },
  }));

  return NextResponse.json({tasks: result});
}
