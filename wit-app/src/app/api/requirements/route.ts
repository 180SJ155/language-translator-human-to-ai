import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements} from "@/lib/db/schema";
import {desc, eq} from "drizzle-orm";

// GET /api/requirements?projectId=xxx
export async function GET(request: Request) {
  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");

  const query = db
    .select()
    .from(requirements)
    .orderBy(desc(requirements.createdAt));

  const rows = projectId
    ? await query.where(eq(requirements.projectId, projectId))
    : await query;

  return NextResponse.json(rows);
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
