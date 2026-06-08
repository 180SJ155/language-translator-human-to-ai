import postgres from "postgres";
import { config } from "./config.js";
import type { SchedulerJob, JobStatus, WitRequirement } from "./types.js";

const sql = postgres(config.db.url);

/**
 * Fetch pending compiled requirements from WIT via HTTP API.
 * Falls back to direct DB query if WIT_BASE_URL is localhost (local dev).
 */
export async function getCompiledRequirements(): Promise<WitRequirement[]> {
  const witUrl = config.wit.baseUrl;

  // Use HTTP API to fetch from remote WIT
  const url = `${witUrl}/api/scheduler/pending`;
  console.log(`[db] 拉取需求: ${url}`);

  const resp = await fetch(url);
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
 * Notify WIT that a requirement has been completed/failed.
 */
export async function notifyWitComplete(
  requirementId: string,
  status: "done" | "failed",
  extra: { branch?: string; grade?: string; summary?: string; errorMessage?: string } = {},
): Promise<void> {
  try {
    const url = `${config.wit.baseUrl}/api/scheduler/complete`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requirementId, status, ...extra }),
    });
    if (!resp.ok) {
      console.warn(`[db] WIT complete 回调失败: ${resp.status}`);
    }
  } catch (err) {
    console.warn(`[db] WIT complete 回调异常:`, err);
  }
}

export async function createJob(
  requirementId: string,
  branchName: string,
): Promise<SchedulerJob> {
  const [row] = await sql`
    INSERT INTO scheduler_jobs (requirement_id, branch_name, status, started_at, attempt_count, error_message, review_grade, review_report, result_summary)
    VALUES (${requirementId}, ${branchName}, 'pending', NOW(), 0, NULL, NULL, NULL, NULL)
    ON CONFLICT (requirement_id) DO UPDATE SET
      status       = 'pending',
      branch_name  = ${branchName},
      started_at   = NOW(),
      finished_at  = NULL,
      attempt_count = 0,
      error_message = NULL,
      review_grade  = NULL,
      review_report = NULL,
      result_summary = NULL,
      updated_at   = NOW()
    RETURNING *
  `;
  return mapRow(row);
}

export async function updateJobStatus(
  jobId: string,
  status: JobStatus,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const updates: Record<string, unknown> = {
    status,
    updated_at: new Date(),
    ...extra,
  };

  if (status === "done" || status === "failed") {
    updates.finished_at = new Date();
  }

  await sql`
    UPDATE scheduler_jobs
    SET ${sql(updates as Record<string, postgres.SerializableParameter>)}
    WHERE id = ${jobId}
  `;
}

export async function updateJobPlan(
  jobId: string,
  plan: unknown,
): Promise<void> {
  await sql`
    UPDATE scheduler_jobs
    SET execution_plan = ${JSON.stringify(plan)}, status = 'planning', updated_at = NOW()
    WHERE id = ${jobId}
  `;
}

export async function updateJobReview(
  jobId: string,
  grade: string,
  report: string,
  summary: string,
  attemptCount: number,
): Promise<void> {
  await sql`
    UPDATE scheduler_jobs
    SET review_grade = ${grade},
        review_report = ${report},
        result_summary = ${summary},
        attempt_count = ${attemptCount},
        status = 'reviewing',
        updated_at = NOW()
    WHERE id = ${jobId}
  `;
}

export async function markJobDone(jobId: string): Promise<void> {
  await updateJobStatus(jobId, "done");
}

export async function markJobFailed(
  jobId: string,
  errorMessage: string,
): Promise<void> {
  await updateJobStatus(jobId, "failed", { error_message: errorMessage });
}


function mapRow(row: Record<string, unknown>): SchedulerJob {
  return {
    id: row.id as string,
    requirementId: row.requirement_id as string,
    status: row.status as JobStatus,
    branchName: row.branch_name as string | null,
    executionPlan: row.execution_plan as SchedulerJob["executionPlan"],
    reviewReport: row.review_report as string | null,
    reviewGrade: row.review_grade as string | null,
    resultSummary: row.result_summary as string | null,
    errorMessage: row.error_message as string | null,
    attemptCount: (row.attempt_count as number) || 0,
    pushedAt: row.pushed_at as Date | null,
    startedAt: row.started_at as Date | null,
    finishedAt: row.finished_at as Date | null,
    createdAt: row.created_at as Date,
    updatedAt: row.updated_at as Date,
  };
}

export { sql };
