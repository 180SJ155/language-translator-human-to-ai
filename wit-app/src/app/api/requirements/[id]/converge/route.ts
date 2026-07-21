import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {runConvergeAndPersist} from "@/lib/spec/converge";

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

  const report = await runConvergeAndPersist(id);
  return NextResponse.json(report);
}
