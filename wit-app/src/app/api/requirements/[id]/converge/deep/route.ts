import {NextResponse} from "next/server";
import {runD3Drift} from "@/lib/spec/converge";

export const maxDuration = 120;

/**
 * POST /api/requirements/[id]/converge/deep
 *
 * D3 spec_drift — AI-powered semantic drift detection.
 * Separate from the machine converge (0 LLM) so user opts in explicitly.
 */
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const result = await runD3Drift(id);
  return NextResponse.json(result);
}
