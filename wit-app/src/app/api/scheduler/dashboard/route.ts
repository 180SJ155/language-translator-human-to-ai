import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, schedulerJobs} from "@/lib/db/schema";
import {eq, sql, desc, count} from "drizzle-orm";

/**
 * GET /api/scheduler/dashboard
 *
 * Returns stats and task list with latest scheduler_job info.
 */
export async function GET() {
  // Get all tasks with project info
  const allTasks = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      projectId: projects.id,
      projectName: projects.name,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .orderBy(tasks.createdAt);

  // Get latest job per task + total job count per task
  const taskIds = allTasks.map((t) => t.id);

  // Fetch latest jobs
  const latestJobs: Record<string, typeof schedulerJobs.$inferSelect> = {};
  const jobCounts: Record<string, number> = {};

  if (taskIds.length > 0) {
    // Get all jobs grouped by task
    const allJobs = await db
      .select()
      .from(schedulerJobs)
      .orderBy(desc(schedulerJobs.createdAt));

    for (const job of allJobs) {
      if (!latestJobs[job.taskId]) {
        latestJobs[job.taskId] = job;
      }
      jobCounts[job.taskId] = (jobCounts[job.taskId] || 0) + 1;
    }
  }

  // Build result
  const taskList = allTasks.map((t) => ({
    taskId: t.id,
    title: t.title,
    taskStatus: t.status,
    projectId: t.projectId,
    projectName: t.projectName,
    latestJob: latestJobs[t.id]
      ? {
          id: latestJobs[t.id].id,
          status: latestJobs[t.id].status,
          branchName: latestJobs[t.id].branchName,
          attemptCount: latestJobs[t.id].attemptCount,
          startedAt: latestJobs[t.id].startedAt,
          finishedAt: latestJobs[t.id].finishedAt,
          errorMessage: latestJobs[t.id].errorMessage,
          reviewGrade: latestJobs[t.id].reviewGrade,
          resultSummary: latestJobs[t.id].resultSummary,
        }
      : null,
    jobHistoryCount: jobCounts[t.id] || 0,
  }));

  // Compute stats
  let pending = 0;
  let inProgress = 0;
  let completed = 0;
  let failed = 0;

  for (const t of taskList) {
    if (!t.latestJob) {
      pending++;
    } else {
      switch (t.latestJob.status) {
        case "pending":
        case "planning":
        case "executing":
        case "verifying":
        case "reviewing":
          inProgress++;
          break;
        case "done":
          completed++;
          break;
        case "failed":
          failed++;
          break;
      }
    }
  }

  return NextResponse.json({
    stats: {
      total: allTasks.length,
      pending,
      inProgress,
      completed,
      failed,
    },
    tasks: taskList,
  });
}
