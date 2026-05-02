import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {projects} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

// GET /api/projects/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db.select().from(projects).where(eq(projects.id, id));
  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json(row);
}

// PATCH /api/projects/[id]
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {name, description, techStack, fileTree} = body;

  const updates: Record<string, unknown> = {updatedAt: new Date()};
  if (name !== undefined) updates.name = name;
  if (description !== undefined) updates.description = description;
  if (techStack !== undefined) updates.techStack = techStack;
  if (fileTree !== undefined) updates.fileTree = fileTree;

  const [row] = await db
    .update(projects)
    .set(updates)
    .where(eq(projects.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json(row);
}

// DELETE /api/projects/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db
    .delete(projects)
    .where(eq(projects.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  return NextResponse.json({deleted: true});
}
