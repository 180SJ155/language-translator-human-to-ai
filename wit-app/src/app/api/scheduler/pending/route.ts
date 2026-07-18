import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, schedulerJobs} from "@/lib/db/schema";
import {eq, and, isNotNull, desc} from "drizzle-orm";
import {resolveUserFromToken} from "@/lib/pat";

/**
 * GET /api/scheduler/pending
 *
 * Requires a Personal Access Token (Authorization: Bearer <token>).
 * Returns tasks eligible for scheduling that are ASSIGNED TO the token's user:
 * 1. Tasks with no scheduler_job (never executed)
 * 2. Tasks whose latest scheduler_job is "pending" (queued via UI "重新执行")
 *
 * Each task carries its `role` (agent specialization) so the local Scheduler
 * can select the right specialized agent.
 *
 * Failed tasks are NOT automatically re-queued.
 */
export async function GET(request: Request) {
  const user = await resolveUserFromToken(request);
  if (!user) {
    return NextResponse.json(
      {error: "Unauthorized: valid Bearer token required"},
      {status: 401},
    );
  }

  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      cursorInstruction: tasks.cursorInstruction,
      acceptanceCriteria: tasks.acceptanceCriteria,
      agentRole: tasks.agentRole,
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
        // 仅下发「分配给该令牌所属用户」的任务，实现多节点精准路由
        eq(tasks.assigneeId, user.id),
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
    // 下发角色，缺省 fullstack（Scheduler 侧会回退到通用 developer）
    role: row.agentRole || "fullstack",
    project: {
      id: row.projectId,
      name: row.projectName,
      repoUrl: row.repoUrl,
      fileTree: row.fileTree,
    },
  }));

  return NextResponse.json({tasks: result});
}
