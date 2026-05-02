import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {projects} from "@/lib/db/schema";
import {desc} from "drizzle-orm";

// GET /api/projects — list all projects
export async function GET() {
  const rows = await db
    .select()
    .from(projects)
    .orderBy(desc(projects.createdAt));
  return NextResponse.json(rows);
}

// POST /api/projects — create a project
export async function POST(request: Request) {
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

  return NextResponse.json(row, {status: 201});
}
