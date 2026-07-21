import { config } from "./config.js";
import type { SchedulerJob, JobStatus, WitTask } from "./types.js";

const witUrl = config.wit.baseUrl;

function apiUrl(path: string): string {
  return `${witUrl}${path}`;
}

async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const authHeaders: Record<string, string> = config.wit.token
    ? {Authorization: `Bearer ${config.wit.token}`}
    : {};
  const resp = await fetch(apiUrl(path), {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
      ...options.headers,
    },
  });
  return resp;
}

function mapJobRow(row: Record<string, unknown>): SchedulerJob {
  return {
    id: row.id as string,
    taskId: (row.taskId ?? row.task_id) as string,
    status: (row.status ?? "pending") as JobStatus,
    branchName: (row.branchName ?? row.branch_name) as string | null,
    executionPlan: (row.executionPlan ?? row.execution_plan) as SchedulerJob["executionPlan"],
    reviewReport: (row.reviewReport ?? row.review_report) as string | null,
    reviewGrade: (row.reviewGrade ?? row.review_grade) as string | null,
    resultSummary: (row.resultSummary ?? row.result_summary) as string | null,
    errorMessage: (row.errorMessage ?? row.error_message) as string | null,
    attemptCount: ((row.attemptCount ?? row.attempt_count) as number) || 0,
    pushedAt: (row.pushedAt ?? row.pushed_at) as Date | null,
    startedAt: (row.startedAt ?? row.started_at) as Date | null,
    finishedAt: (row.finishedAt ?? row.finished_at) as Date | null,
    createdAt: (row.createdAt ?? row.created_at) as Date,
    updatedAt: (row.updatedAt ?? row.updated_at) as Date,
  };
}

/**
 * Fetch pending tasks from WIT.
 */
export async function getPendingTasks(): Promise<WitTask[]> {
  const url = "/api/scheduler/pending";
  console.log(`[db] 拉取待执行任务: ${apiUrl(url)}`);

  const resp = await apiFetch(url);
  if (!resp.ok) {
    throw new Error(`WIT API 错误: ${resp.status} ${resp.statusText}`);
  }

  const data = await resp.json();
  const rows = data.tasks || [];

  return rows.map((row: Record<string, unknown>) => ({
    id: row.id as string,
    title: row.title as string,
    status: row.status as string,
    cursorInstruction: row.cursorInstruction as string | null,
    // 以下字段 WIT 可能未下发，缺失时 scheduler 会降级（role→fullstack，无 acceptance 则按指令执行）
    role: (row.role ?? null) as WitTask["role"],
    acceptanceCriteria: (row.acceptanceCriteria ?? null) as WitTask["acceptanceCriteria"],
    project: row.project
      ? {
          id: (row.project as Record<string, unknown>).id as string,
          name: (row.project as Record<string, unknown>).name as string,
          description: null,
          repoUrl: (row.project as Record<string, unknown>).repoUrl as string | null,
          fileTree: (row.project as Record<string, unknown>).fileTree as string | null,
        }
      : undefined,
    prototypeIds: Array.isArray(row.prototypeIds)
      ? (row.prototypeIds as string[])
      : undefined,
    prototypes: Array.isArray(row.prototypes)
      ? (row.prototypes as WitTask["prototypes"])
      : undefined,
  }));
}

/** @deprecated Use getPendingTasks instead */
export const getCompiledRequirements = getPendingTasks;

/**
 * Create a new scheduler job, or reuse an existing "pending" one.
 *
 * When the UI "重新执行" button creates a pending job, the scheduler
 * should reuse it instead of creating a duplicate.
 */
export async function createJob(
  taskId: string,
  branchName: string,
): Promise<SchedulerJob> {
  // Check for an existing pending job (created by UI "重新执行")
  const listResp = await apiFetch(`/api/scheduler/jobs?taskId=${taskId}`);
  if (listResp.ok) {
    const jobs: Array<Record<string, unknown>> = await listResp.json();
    const pendingJob = jobs.find((j) => j.status === "pending");
    if (pendingJob) {
      console.log(`[db] 复用已有的 pending job: ${pendingJob.id}`);
      return mapJobRow(pendingJob);
    }
  }

  // No pending job — create a new one
  const resp = await apiFetch("/api/scheduler/jobs", {
    method: "POST",
    body: JSON.stringify({ taskId, branchName }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`创建 Job 失败: ${resp.status} ${text}`);
  }

  const row = await resp.json();
  return mapJobRow(row);
}

/**
 * Update job status and other fields.
 */
export async function updateJobStatus(
  jobId: string,
  status: JobStatus,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const resp = await apiFetch(`/api/scheduler/jobs/${jobId}`, {
    method: "PATCH",
    body: JSON.stringify({ status, ...extra }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`更新 Job 状态失败: ${resp.status} ${text}`);
  }
}

/**
 * Update job execution plan.
 */
export async function updateJobPlan(
  jobId: string,
  plan: unknown,
): Promise<void> {
  const resp = await apiFetch(`/api/scheduler/jobs/${jobId}`, {
    method: "PATCH",
    body: JSON.stringify({ executionPlan: plan, status: "planning" }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`更新 Job Plan 失败: ${resp.status} ${text}`);
  }
}

/**
 * Update job review results.
 */
export async function updateJobReview(
  jobId: string,
  grade: string,
  report: string,
  summary: string,
  attemptCount: number,
): Promise<void> {
  const resp = await apiFetch(`/api/scheduler/jobs/${jobId}`, {
    method: "PATCH",
    body: JSON.stringify({
      reviewGrade: grade,
      reviewReport: report,
      resultSummary: summary,
      attemptCount,
      status: "reviewing",
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`更新 Job Review 失败: ${resp.status} ${text}`);
  }
}

/**
 * Best-effort status update — swallows errors instead of throwing.
 *
 * Used for transitions that depend on optional WIT-side schema (e.g. the
 * "verifying" enum value or the "iterations" jsonb column). If the WIT instance
 * hasn't applied that migration yet, the loop must keep running rather than
 * abort, so we log a warning and continue.
 */
export async function updateJobStatusSafe(
  jobId: string,
  status: JobStatus,
  extra: Record<string, unknown> = {},
): Promise<void> {
  try {
    await updateJobStatus(jobId, status, extra);
  } catch (err) {
    console.warn(
      `[db] 更新 Job 状态(${status})失败，忽略并继续: ${err instanceof Error ? err.message : err}`,
    );
  }
}

/** Persist per-iteration verification/review records (optional WIT column). */
export async function updateJobIterations(
  jobId: string,
  iterations: unknown,
): Promise<void> {
  try {
    const resp = await apiFetch(`/api/scheduler/jobs/${jobId}`, {
      method: "PATCH",
      body: JSON.stringify({ iterations }),
    });
    if (!resp.ok) {
      console.warn(`[db] 更新 Job iterations 失败(忽略): ${resp.status}`);
    }
  } catch (err) {
    console.warn(`[db] 更新 Job iterations 异常(忽略):`, err);
  }
}

export async function markJobDone(jobId: string): Promise<void> {
  await updateJobStatus(jobId, "done");
}

export async function markJobFailed(
  jobId: string,
  errorMessage: string,
): Promise<void> {
  await updateJobStatus(jobId, "failed", { errorMessage });
}

/**
 * Set a task's status to "in_progress".
 * Called by the orchestrator when it actually starts executing.
 */
export async function setTaskInProgress(taskId: string): Promise<void> {
  await apiFetch(`/api/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "in_progress" }),
  });
}

/**
 * Notify WIT that a task has been completed/failed.
 */
export async function notifyWitComplete(
  taskId: string,
  status: "done" | "failed",
  extra: { branch?: string; grade?: string; summary?: string; errorMessage?: string } = {},
): Promise<void> {
  try {
    const resp = await apiFetch("/api/scheduler/complete", {
      method: "POST",
      body: JSON.stringify({ taskId, status, ...extra }),
    });
    if (!resp.ok) {
      console.warn(`[db] WIT complete 回调失败: ${resp.status}`);
    }
  } catch (err) {
    console.warn(`[db] WIT complete 回调异常:`, err);
  }
}

// No-op for compatibility — no direct DB connection to close.
export const sql = { end: async () => {} };
