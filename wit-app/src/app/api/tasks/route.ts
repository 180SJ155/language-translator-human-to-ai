import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks, projects, outputs, requirements} from "@/lib/db/schema";
import {eq, asc} from "drizzle-orm";

// GET /api/tasks — list all tasks with project name and requirementId/title
export async function GET() {
  const rows = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      cursorInstruction: tasks.cursorInstruction,
      status: tasks.status,
      orderIndex: tasks.orderIndex,
      projectId: tasks.projectId,
      projectName: projects.name,
      requirementId: outputs.requirementId,
      requirementTitle: requirements.title,
    })
    .from(tasks)
    .leftJoin(projects, eq(tasks.projectId, projects.id))
    .leftJoin(outputs, eq(tasks.outputId, outputs.id))
    .leftJoin(requirements, eq(outputs.requirementId, requirements.id))
    .orderBy(asc(tasks.orderIndex));
  return NextResponse.json(rows);
}
