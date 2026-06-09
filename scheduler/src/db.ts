import { config } from "./config.js";
import type { SchedulerJob, JobStatus, WitRequirement } from "./types.js";

const witUrl = config.wit.baseUrl;

function apiUrl(path: string): string {
  return `${witUrl}${path}`;
}

async function apiFetch(path: string, options: RequestInit = {}): Promise<Response> {
  const resp = await fetch(apiUrl(path), {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  return resp;
}

function mapJobRow(row: Record<string, unknown>): SchedulerJob {
  return {
    id: row.id as string,
    requirementId: (row.requirementId ?? row.requirement_id) as string,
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
 * Fetch pending compiled requirements from WIT.
 */
export async function getCompiledRequirements(): Promise<WitRequirement[]> {
  const url = "/api/scheduler/pending";
  console.log(`[db] 拉取需求: ${apiUrl(url)}`);

  const resp = await apiFetch(url);
  if (!resp.ok) {
    throw new Error(`WIT API 错误: ${resp.status} ${resp.statusText}`);
  }

  const data = await resp.json();
  const rows = data.requirements || [];

  return rows.map((row: Record<string, unknown>) => ({
    id: row.id as string,
    projectId: (row.project as Record<string, unknown>)?.id as string || "",
    title: row.title as string,
    status: row.status as string,
    cursorInstructions: row.cursorInstructions as string | null,
    project: row.project
      ? {
          id: (row.project as Record<string, unknown>).id as string,
          name: (row.project as Record<string, unknown>).name as string,
          description: null,
          repoUrl: (row.project as Record<string, unknown>).repoUrl as string | null,
          fileTree: (row.project as Record<string, unknown>).fileTree as string | null,
        }
      : undefined,
  }));
}

/**
 * Create a new scheduler job (or reset existing one).
 */
export async function createJob(
  requirementId: string,
  branchName: string,
): Promise<SchedulerJob> {
  const resp = await apiFetch("/api/scheduler/jobs", {
    method: "POST",
    body: JSON.stringify({ requirementId, branchName }),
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
 * Notify WIT that a requirement has been completed/failed.
 */
export async function notifyWitComplete(
  requirementId: string,
  status: "done" | "failed",
  extra: { branch?: string; grade?: string; summary?: string; errorMessage?: string } = {},
): Promise<void> {
  try {
    const resp = await apiFetch("/api/scheduler/complete", {
      method: "POST",
      body: JSON.stringify({ requirementId, status, ...extra }),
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
