import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {tasks, requirements, schedulerJobs} from "@/lib/db/schema";
import {eq, desc, inArray} from "drizzle-orm";

/**
 * GET /api/projects/[id]/stats
 * Project-centric aggregates for the overview dashboard:
 * completion rate, task status breakdown, requirement count, and gap analysis.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const {id} = await params;

  const projectTasks = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      assigneeId: tasks.assigneeId,
    })
    .from(tasks)
    .where(eq(tasks.projectId, id));

  const reqRows = await db
    .select({id: requirements.id, status: requirements.status})
    .from(requirements)
    .where(eq(requirements.projectId, id));

  const statusCounts = {
    pending: 0,
    in_progress: 0,
    ai_completed: 0,
    completed: 0,
  };
  for (const t of projectTasks) {
    if (t.status in statusCounts) {
      statusCounts[t.status as keyof typeof statusCounts] += 1;
    }
  }

  const total = projectTasks.length;
  const completed = statusCounts.completed;
  const completionRate = total === 0 ? 0 : Math.round((completed / total) * 100);

  // ── Gap analysis ─────────────────────────────────────
  const gaps: {type: string; severity: "warning" | "danger"; message: string}[] =
    [];

  // 1. Pending tasks without an assignee will never be pulled
  const unassignedPending = projectTasks.filter(
    (t) => t.status === "pending" && !t.assigneeId,
  ).length;
  if (unassignedPending > 0) {
    gaps.push({
      type: "unassigned",
      severity: "warning",
      message: `${unassignedPending} 个待执行任务未分配执行人，不会被本地节点拉取`,
    });
  }

  // 2. AI-completed tasks awaiting human review
  if (statusCounts.ai_completed > 0) {
    gaps.push({
      type: "awaiting_review",
      severity: "warning",
      message: `${statusCounts.ai_completed} 个任务已由 AI 完成，等待人工审核合并`,
    });
  }

  // 3. Tasks whose latest scheduler job failed (blocking risk)
  if (projectTasks.length > 0) {
    const taskIds = projectTasks.map((t) => t.id);
    const jobs = await db
      .select({
        taskId: schedulerJobs.taskId,
        status: schedulerJobs.status,
      })
      .from(schedulerJobs)
      .where(inArray(schedulerJobs.taskId, taskIds))
      .orderBy(desc(schedulerJobs.createdAt));

    const latestByTask = new Map<string, string>();
    for (const j of jobs) {
      if (!latestByTask.has(j.taskId)) latestByTask.set(j.taskId, j.status);
    }
    const failedCount = Array.from(latestByTask.values()).filter(
      (s) => s === "failed",
    ).length;
    if (failedCount > 0) {
      gaps.push({
        type: "failed",
        severity: "danger",
        message: `${failedCount} 个任务最近一次执行失败，存在延期风险，建议排查`,
      });
    }
  }

  return NextResponse.json({
    completionRate,
    total,
    statusCounts,
    requirementCount: reqRows.length,
    gaps,
  });
}
