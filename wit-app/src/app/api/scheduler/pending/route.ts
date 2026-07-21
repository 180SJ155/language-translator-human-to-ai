import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, prototypes, schedulerJobs} from "@/lib/db/schema";
import {eq, and, isNotNull, desc, inArray} from "drizzle-orm";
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
      metadata: tasks.metadata,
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

  // 收集所有关联的原型 ID（从 task.metadata.prototypeIds）→ 一次批量拉 metadata
  const allPrototypeIds = new Set<string>();
  const prototypeIdsByTask = new Map<string, string[]>();
  for (const row of eligible) {
    const meta = (row.metadata ?? {}) as {prototypeIds?: string[]};
    const ids = Array.isArray(meta.prototypeIds) ? meta.prototypeIds : [];
    prototypeIdsByTask.set(row.id, ids);
    ids.forEach((id) => allPrototypeIds.add(id));
  }

  let prototypeMetaMap = new Map<
    string,
    {
      id: string;
      title: string;
      framework: string;
      version: number;
      status: string;
      previewToken: string;
    }
  >();
  if (allPrototypeIds.size > 0) {
    const protos = await db
      .select({
        id: prototypes.id,
        title: prototypes.title,
        framework: prototypes.framework,
        version: prototypes.version,
        status: prototypes.status,
        previewToken: prototypes.previewToken,
      })
      .from(prototypes)
      .where(inArray(prototypes.id, Array.from(allPrototypeIds)));
    for (const p of protos) {
      prototypeMetaMap.set(p.id, p);
    }
  }

  const result = eligible.map((row) => {
    const ids = prototypeIdsByTask.get(row.id) ?? [];
    return {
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
      // 关联原型：仅 metadata（不含 source），scheduler 端按需拉取
      prototypeIds: ids,
      prototypes: ids
        .map((pid) => prototypeMetaMap.get(pid))
        .filter((p): p is NonNullable<typeof p> => !!p),
    };
  });

  return NextResponse.json({tasks: result});
}
