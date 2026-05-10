import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {projects} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {encryptToken} from "@/lib/crypto";

// GET /api/projects/[id]
// Returns project data. repoTokenEncrypted is never exposed; hasRepoToken indicates whether one is stored.
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const [row] = await db.select().from(projects).where(eq(projects.id, id));
  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  const {repoTokenEncrypted, ...safe} = row;
  return NextResponse.json({
    ...safe,
    hasRepoToken: !!repoTokenEncrypted,
  });
}

// PATCH /api/projects/[id]
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {name, description, techStack, fileTree, repoUsername, repoToken} =
    body;

  const updates: Record<string, unknown> = {updatedAt: new Date()};
  if (name !== undefined) updates.name = name;
  if (description !== undefined) updates.description = description;
  if (techStack !== undefined) updates.techStack = techStack;
  if (fileTree !== undefined) updates.fileTree = fileTree;
  // Credential update (token is encrypted before storing)
  if (repoUsername !== undefined) updates.repoUsername = repoUsername || null;
  if (repoToken !== undefined) {
    updates.repoTokenEncrypted = repoToken ? encryptToken(repoToken) : null;
  }

  const [row] = await db
    .update(projects)
    .set(updates)
    .where(eq(projects.id, id))
    .returning();

  if (!row) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }
  const {repoTokenEncrypted, ...safe} = row;
  return NextResponse.json({
    ...safe,
    hasRepoToken: !!repoTokenEncrypted,
  });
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
