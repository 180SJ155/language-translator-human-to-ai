import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { db } from "@/lib/db";
import { projects, userProjects } from "@/lib/db/schema";
import { desc, eq, inArray } from "drizzle-orm";

// GET /api/projects — list projects isolated by user
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const roleName = session.user.role?.name;
  let rows;

  // 超级管理员 看到所有项目
  if (roleName === "超级管理员") {
    rows = await db
      .select()
      .from(projects)
      .orderBy(desc(projects.createdAt));
  } else {
    // 普通用户只看到自己关联的项目
    const myProjectLinks = await db
      .select({ projectId: userProjects.projectId })
      .from(userProjects)
      .where(eq(userProjects.userId, session.user.id));

    if (myProjectLinks.length === 0) {
      rows = [];
    } else {
      const myProjectIds = myProjectLinks.map(l => l.projectId);
      rows = await db
        .select()
        .from(projects)
        .where(inArray(projects.id, myProjectIds))
        .orderBy(desc(projects.createdAt));
    }
  }

  return NextResponse.json(rows);
}

// POST /api/projects — create a project
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { name, description, techStack, fileTree } = body;

  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }

  const [row] = await db
    .insert(projects)
    .values({
      name: name.trim(),
      description: description || null,
      techStack: Array.isArray(techStack) ? techStack : [],
      fileTree: fileTree || null,
    })
    .returning();

  // 自动将创建的项目分配给当前用户
  await db.insert(userProjects).values({
    userId: session.user.id,
    projectId: row.id,
  });

  return NextResponse.json(row, { status: 201 });
}
