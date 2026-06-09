import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, schedulerJobs} from "@/lib/db/schema";
import {eq, and, isNotNull, notInArray, sql} from "drizzle-orm";

/**
 * GET /api/scheduler/pending
 *
 * Returns all tasks in "pending" status that have cursorInstruction
 * and have NOT been dispatched (no non-failed scheduler_jobs record).
 *
 * No auth required — intended for internal scheduler use.
 * In production, restrict via network/firewall or add a shared secret header.
 */
export async function GET() {
  const dispatchedTaskIds = db
    .select({id: schedulerJobs.taskId})
    .from(schedulerJobs)
    .where(sql`${schedulerJobs.status} != 'failed'`);

  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      cursorInstruction: tasks.cursorInstruction,
      projectId: projects.id,
      projectName: projects.name,
      repoUrl: projects.repoUrl,
      fileTree: projects.fileTree,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .where(
      and(
        eq(tasks.status, "pending"),
        isNotNull(tasks.cursorInstruction),
        notInArray(tasks.id, dispatchedTaskIds),
      ),
    )
    .orderBy(tasks.createdAt);

  const result = rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    cursorInstruction: row.cursorInstruction,
    project: {
      id: row.projectId,
      name: row.projectName,
      repoUrl: row.repoUrl,
      fileTree: row.fileTree,
    },
  }));

  return NextResponse.json({tasks: result});
}
