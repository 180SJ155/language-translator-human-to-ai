import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements, schedulerJobs} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

interface CompleteBody {
  requirementId: string;
  status: "done" | "failed";
  branch?: string;
  grade?: string;
  summary?: string;
  errorMessage?: string;
}

/**
 * POST /api/scheduler/complete
 *
 * Called by the scheduler after a requirement has been processed.
 * Updates or creates the scheduler_jobs record and optionally
 * updates the requirement status.
 */
export async function POST(request: Request) {
  let body: CompleteBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({error: "Invalid JSON"}, {status: 400});
  }

  const {requirementId, status, branch, grade, summary, errorMessage} = body;

  if (!requirementId || !status) {
    return NextResponse.json(
      {error: "requirementId and status are required"},
      {status: 400},
    );
  }

  if (!["done", "failed"].includes(status)) {
    return NextResponse.json(
      {error: "status must be 'done' or 'failed'"},
      {status: 400},
    );
  }

  // Upsert scheduler_jobs
  await db
    .insert(schedulerJobs)
    .values({
      requirementId,
      status,
      branchName: branch ?? null,
      reviewGrade: grade ?? null,
      resultSummary: summary ?? null,
      errorMessage: errorMessage ?? null,
      finishedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: schedulerJobs.requirementId,
      set: {
        status,
        branchName: branch ?? null,
        reviewGrade: grade ?? null,
        resultSummary: summary ?? null,
        errorMessage: errorMessage ?? null,
        finishedAt: new Date(),
        updatedAt: new Date(),
      },
    });

  // If done, optionally mark the requirement status (keep as "compiled" — don't change)
  // The user will manually verify and update status after reviewing the branch

  return NextResponse.json({ok: true, requirementId, status});
}
