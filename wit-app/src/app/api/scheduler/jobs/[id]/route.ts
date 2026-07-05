import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {schedulerJobs} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

/**
 * GET /api/scheduler/jobs/[id]
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db
    .select()
    .from(schedulerJobs)
    .where(eq(schedulerJobs.id, id));

  if (!row) {
    return NextResponse.json({error: "Job not found"}, {status: 404});
  }
  return NextResponse.json(row);
}

/**
 * PATCH /api/scheduler/jobs/[id]
 *
 * Update job fields: status, executionPlan, reviewReport, reviewGrade,
 * resultSummary, errorMessage, attemptCount, branchName.
 */
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();

  const allowedKeys = new Set([
    "status",
    "executionPlan",
    "reviewReport",
    "reviewGrade",
    "resultSummary",
    "errorMessage",
    "attemptCount",
    "branchName",
    "iterations",
  ]);

  const updates: Record<string, unknown> = {updatedAt: new Date()};

  for (const [key, value] of Object.entries(body)) {
    if (allowedKeys.has(key)) {
      updates[key] = value;
    }
  }

  const status = updates.status as string | undefined;
  if (status === "done" || status === "failed") {
    updates.finishedAt = new Date();
  }

  const [row] = await db
    .update(schedulerJobs)
    .set(updates)
    .where(eq(schedulerJobs.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "Job not found"}, {status: 404});
  }
  return NextResponse.json(row);
}
