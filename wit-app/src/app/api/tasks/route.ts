import {NextResponse} from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import {db} from "@/lib/db";
import {
  tasks,
  projects,
  outputs,
  requirements,
  userProjects,
  users,
} from "@/lib/db/schema";
import {and, eq, asc, inArray} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";

// GET /api/tasks?projectId=xxx&requirementId=xxx — list accessible tasks
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const roleName = (session.user as {role?: {name?: string}}).role?.name;
  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  const requirementId = searchParams.get("requirementId");

  let allowedProjectIds: string[] | null = null;
  if (roleName !== "超级管理员") {
    const myProjectLinks = await db
      .select({ projectId: userProjects.projectId })
      .from(userProjects)
      .where(eq(userProjects.userId, session.user.id));
    
    allowedProjectIds = myProjectLinks.map(l => l.projectId);
    
    if (allowedProjectIds.length === 0) {
      return NextResponse.json([]);
    }
  }

  const assignee = alias(users, "assignee");
  const recommended = alias(users, "recommended");

  const query = db
    .select({
      id: tasks.id,
      title: tasks.title,
      cursorInstruction: tasks.cursorInstruction,
      status: tasks.status,
      branchName: tasks.branchName,
      orderIndex: tasks.orderIndex,
      createdAt: tasks.createdAt,
      testCases: tasks.testCases,
      projectId: tasks.projectId,
      projectName: projects.name,
      requirementId: outputs.requirementId,
      requirementTitle: requirements.title,
      agentRole: tasks.agentRole,
      assigneeId: tasks.assigneeId,
      assigneeName: assignee.username,
      recommendedAssigneeId: tasks.recommendedAssigneeId,
      recommendedAssigneeName: recommended.username,
      recommendationReason: tasks.recommendationReason,
    })
    .from(tasks)
    .leftJoin(projects, eq(tasks.projectId, projects.id))
    .leftJoin(outputs, eq(tasks.outputId, outputs.id))
    .leftJoin(requirements, eq(outputs.requirementId, requirements.id))
    .leftJoin(assignee, eq(tasks.assigneeId, assignee.id))
    .leftJoin(recommended, eq(tasks.recommendedAssigneeId, recommended.id))
    .orderBy(asc(tasks.orderIndex));

  const conditions = [];
  if (allowedProjectIds) {
    conditions.push(inArray(tasks.projectId, allowedProjectIds));
  }
  if (projectId) {
    conditions.push(eq(tasks.projectId, projectId));
  }
  if (requirementId) {
    conditions.push(eq(outputs.requirementId, requirementId));
  }

  const rows =
    conditions.length > 0 ? await query.where(and(...conditions)) : await query;

  return NextResponse.json(rows);
}
