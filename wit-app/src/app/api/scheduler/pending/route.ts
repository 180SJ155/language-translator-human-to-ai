import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements, outputs, projects, schedulerJobs} from "@/lib/db/schema";
import {eq, and, isNotNull, notInArray, sql} from "drizzle-orm";

/**
 * GET /api/scheduler/pending
 *
 * Returns all requirements in "compiled" status that have cursorInstructions
 * and have NOT been dispatched (no non-failed scheduler_jobs record).
 *
 * No auth required — intended for internal scheduler use.
 * In production, restrict via network/firewall or add a shared secret header.
 */
export async function GET() {
  const dispatchedIds = db
    .select({id: schedulerJobs.requirementId})
    .from(schedulerJobs)
    .where(sql`${schedulerJobs.status} != 'failed'`);

  const rows = await db
    .select({
      id: requirements.id,
      title: requirements.title,
      status: requirements.status,
      cursorInstructions: outputs.cursorInstructions,
      projectId: projects.id,
      projectName: projects.name,
      repoUrl: projects.repoUrl,
      fileTree: projects.fileTree,
    })
    .from(requirements)
    .innerJoin(outputs, eq(outputs.requirementId, requirements.id))
    .innerJoin(projects, eq(projects.id, requirements.projectId))
    .where(
      and(
        eq(requirements.status, "compiled"),
        isNotNull(outputs.cursorInstructions),
        notInArray(requirements.id, dispatchedIds),
      ),
    )
    .orderBy(requirements.updatedAt);

  const result = rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    cursorInstructions: row.cursorInstructions,
    project: {
      id: row.projectId,
      name: row.projectName,
      repoUrl: row.repoUrl,
      fileTree: row.fileTree,
    },
  }));

  return NextResponse.json({requirements: result});
}
