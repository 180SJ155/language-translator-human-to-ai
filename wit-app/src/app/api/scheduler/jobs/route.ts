import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {schedulerJobs} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

/**
 * POST /api/scheduler/jobs
 *
 * Create a new scheduler job (or reset an existing one).
 */
export async function POST(request: Request) {
  const body = await request.json();
  const {requirementId, branchName} = body;

  if (!requirementId || !branchName) {
    return NextResponse.json(
      {error: "requirementId and branchName are required"},
      {status: 400},
    );
  }

  const [row] = await db
    .insert(schedulerJobs)
    .values({
      requirementId,
      branchName,
      status: "pending",
      startedAt: new Date(),
      attemptCount: 0,
    })
    .onConflictDoUpdate({
      target: schedulerJobs.requirementId,
      set: {
        status: "pending",
        branchName,
        startedAt: new Date(),
        finishedAt: null,
        attemptCount: 0,
        errorMessage: null,
        reviewGrade: null,
        reviewReport: null,
        resultSummary: null,
        updatedAt: new Date(),
      },
    })
    .returning();

  return NextResponse.json(row);
}

/**
 * GET /api/scheduler/jobs?requirementId=xxx
 *
 * List jobs, optionally filtered by requirementId.
 */
export async function GET(request: Request) {
  const {searchParams} = new URL(request.url);
  const requirementId = searchParams.get("requirementId");

  const query = db.select().from(schedulerJobs).orderBy(schedulerJobs.createdAt);
  const rows = requirementId
    ? await query.where(eq(schedulerJobs.requirementId, requirementId))
    : await query;

  return NextResponse.json(rows);
}
