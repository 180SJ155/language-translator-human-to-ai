import {NextResponse} from "next/server";
import {getServerSession} from "next-auth/next";
import {authOptions} from "@/lib/auth";
import {db} from "@/lib/db";
import {projects, userProjects, type Project} from "@/lib/db/schema";
import {desc, eq, inArray} from "drizzle-orm";

// GET /api/projects — list projects isolated by user
//   ?lite=1  只返回 {id, name}（给 chat 页面的项目选择器用）
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const {searchParams} = new URL(request.url);
  const lite = searchParams.get("lite") === "1";

  const roleName = session.user.role?.name;
  let rows: Project[];

  if (roleName === "超级管理员") {
    rows = await db.select().from(projects).orderBy(desc(projects.createdAt));
  } else {
    const myProjectLinks = await db
      .select({projectId: userProjects.projectId})
      .from(userProjects)
      .where(eq(userProjects.userId, session.user.id));

    if (myProjectLinks.length === 0) {
      rows = [];
    } else {
      const myProjectIds = myProjectLinks.map((l) => l.projectId);
      rows = await db
        .select()
        .from(projects)
        .where(inArray(projects.id, myProjectIds))
        .orderBy(desc(projects.createdAt));
    }
  }

  if (lite) {
    return NextResponse.json(rows.map((r) => ({id: r.id, name: r.name})));
  }
  return NextResponse.json(rows);
}

// POST /api/projects — create a project
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({error: "Unauthorized"}, {status: 401});
  }

  const body = await request.json();
  const {name, description, techStack, fileTree} = body;

  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return NextResponse.json({error: "name is required"}, {status: 400});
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

  return NextResponse.json(row, {status: 201});
}
