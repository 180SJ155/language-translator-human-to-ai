import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {consistencyRuns, outputs} from "@/lib/db/schema";
import {and, desc, eq} from "drizzle-orm";

/**
 * GET /api/requirements/[id]/consistency-runs
 * List all consistency run attempts for the requirement, newest first.
 * Includes the final AI report and machine report from the latest run.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const runs = await db
    .select({
      id: consistencyRuns.id,
      attemptNo: consistencyRuns.attemptNo,
      trigger: consistencyRuns.trigger,
      status: consistencyRuns.status,
      machineReport: consistencyRuns.machineReport,
      aiReport: consistencyRuns.aiReport,
      fixHints: consistencyRuns.fixHints,
      durationMs: consistencyRuns.durationMs,
      error: consistencyRuns.error,
      createdAt: consistencyRuns.createdAt,
      completedAt: consistencyRuns.completedAt,
    })
    .from(consistencyRuns)
    .where(eq(consistencyRuns.requirementId, id))
    .orderBy(desc(consistencyRuns.createdAt));

  const [latestOutput] = await db
    .select({latestConsistencyRunId: outputs.latestConsistencyRunId})
    .from(outputs)
    .where(eq(outputs.requirementId, id))
    .orderBy(desc(outputs.createdAt))
    .limit(1);

  return NextResponse.json({
    runs,
    totalAttempts: runs.length,
    latestRunId: latestOutput?.latestConsistencyRunId ?? null,
  });
}
