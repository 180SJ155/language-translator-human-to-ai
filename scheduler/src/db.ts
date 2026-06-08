import postgres from "postgres";
import { config } from "./config.js";
import type { SchedulerJob, JobStatus, WitRequirement } from "./types.js";

const sql = postgres(config.db.url);

export async function getCompiledRequirements(): Promise<WitRequirement[]> {
  const rows = await sql`
    SELECT 
      r.id, r.project_id as "projectId", r.title, r.status,
      o.cursor_instructions as "cursorInstructions",
      p.name as "projectName", p.repo_url as "repoUrl", p.file_tree as "fileTree"
    FROM requirements r
    JOIN outputs o ON o.requirement_id = r.id
    JOIN projects p ON p.id = r.project_id
    WHERE r.status = 'compiled'
      AND o.cursor_instructions IS NOT NULL
      AND r.id NOT IN (SELECT requirement_id FROM scheduler_jobs WHERE status != 'failed')
    ORDER BY r.updated_at ASC
  `;

  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    status: row.status,
    cursorInstructions: row.cursorInstructions,
    project: {
      id: row.projectId,
      name: row.projectName,
      description: null,
      repoUrl: row.repoUrl,
      fileTree: row.fileTree,
    },
  }));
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

export async function markTasksCompleted(requirementId: string): Promise<void> {
  await sql`
    UPDATE tasks
    SET status = 'completed'
    WHERE output_id IN (
      SELECT id FROM outputs WHERE requirement_id = ${requirementId}
    )
  `;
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
