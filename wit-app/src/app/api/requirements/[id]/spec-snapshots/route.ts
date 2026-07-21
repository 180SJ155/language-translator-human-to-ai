import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {specSnapshots} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";

/**
 * GET /api/requirements/[id]/spec-snapshots
 * List all spec_snapshots for the requirement, newest first.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const snapshots = await db
    .select({
      id: specSnapshots.id,
      version: specSnapshots.version,
      trigger: specSnapshots.trigger,
      specItemCount: specSnapshots.specItems,
      tasksSummary: specSnapshots.tasksSummary,
      machineReport: specSnapshots.machineReport,
      aiReport: specSnapshots.aiReport,
      createdAt: specSnapshots.createdAt,
    })
    .from(specSnapshots)
    .where(eq(specSnapshots.requirementId, id))
    .orderBy(desc(specSnapshots.version));

  const items = snapshots.map((s) => {
    const specItems = (s.specItemCount as unknown[] | null) ?? [];
    const tasks = (s.tasksSummary as unknown[] | null) ?? [];
    return {
      id: s.id,
      version: s.version,
      trigger: s.trigger,
      createdAt: s.createdAt,
      stats: {
        specItemCount: specItems.length,
        taskCount: tasks.length,
        hasMachineReport: !!s.machineReport,
        hasAiReport: !!s.aiReport,
      },
    };
  });

  return NextResponse.json({snapshots: items});
}
