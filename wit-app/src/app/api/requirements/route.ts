import {NextResponse} from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import {db} from "@/lib/db";
import {requirements, outputs, tasks, userProjects} from "@/lib/db/schema";
import {desc, eq, inArray, and} from "drizzle-orm";

// GET /api/requirements?projectId=xxx
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const roleName = (session.user as any).role?.name;

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");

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

  const query = db
    .select()
    .from(requirements)
    .orderBy(desc(requirements.createdAt));

  let condition;
  if (projectId && allowedProjectIds) {
    condition = and(eq(requirements.projectId, projectId), inArray(requirements.projectId, allowedProjectIds));
  } else if (projectId) {
    condition = eq(requirements.projectId, projectId);
  } else if (allowedProjectIds) {
    condition = inArray(requirements.projectId, allowedProjectIds);
  }

  const rows = condition ? await query.where(condition) : await query;

  // Determine which requirements have kanban tasks generated
  // requirements → outputs → tasks
  if (rows.length === 0) return NextResponse.json([]);

  const reqIds = rows.map((r) => r.id);
  const outputRows = await db
    .select({requirementId: outputs.requirementId, outputId: outputs.id})
    .from(outputs)
    .where(inArray(outputs.requirementId, reqIds));

  const outputIds = outputRows.map((o) => o.outputId);
  const kanbanOutputIds = new Set<string>();
  if (outputIds.length > 0) {
    const taskRows = await db
      .select({outputId: tasks.outputId})
      .from(tasks)
      .where(inArray(tasks.outputId, outputIds));
    taskRows.forEach((t) => kanbanOutputIds.add(t.outputId));
  }

  const outputsByReqId = new Map<string, string>();
  outputRows.forEach((o) => outputsByReqId.set(o.requirementId, o.outputId));

  const result = rows.map((r) => ({
    ...r,
    hasKanban: kanbanOutputIds.has(outputsByReqId.get(r.id) ?? ""),
  }));

  return NextResponse.json(result);
}

// POST /api/requirements
export async function POST(request: Request) {
  const body = await request.json();
  const {projectId, title, rawText} = body;

  if (!projectId || !title) {
    return NextResponse.json(
      {error: "projectId and title are required"},
      {status: 400},
    );
  }

  const [row] = await db
    .insert(requirements)
    .values({
      projectId,
      title: title.trim(),
      rawText: rawText || null,
      status: "draft",
    })
    .returning();

  return NextResponse.json(row, {status: 201});
}
