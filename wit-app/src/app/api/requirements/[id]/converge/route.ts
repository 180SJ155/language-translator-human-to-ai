import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements, outputs} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";
import {runConverge} from "@/lib/spec/converge";

export const maxDuration = 60;

/**
 * POST /api/requirements/[id]/converge
 * Run drift detection against the latest spec_snapshot.
 * Returns a driftReport; persists it to outputs.metadata.driftReport of the latest output.
 */
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const report = await runConverge({requirementId: id});

  // 把报告写到最新 output 的 metadata.driftReport（方便 UI 读取）
  const [latestOutput] = await db
    .select({id: outputs.id, metadata: outputs.metadata})
    .from(outputs)
    .where(eq(outputs.requirementId, id))
    .orderBy(desc(outputs.createdAt))
    .limit(1);

  if (latestOutput) {
    const newMetadata = {
      ...(latestOutput.metadata as Record<string, unknown>),
      driftReport: report,
      driftReportGeneratedAt: report.generatedAt,
    };
    await db
      .update(outputs)
      .set({metadata: newMetadata})
      .where(eq(outputs.id, latestOutput.id));
  }

  return NextResponse.json(report);
}
