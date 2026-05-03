import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { projectAnalyses, projects } from "@/lib/db/schema";
import { eq, and, desc } from "drizzle-orm";

// GET /api/projects/[id]/repo-analysis — return the latest done analysis
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [row] = await db
    .select()
    .from(projectAnalyses)
    .where(
      and(
        eq(projectAnalyses.projectId, id),
        eq(projectAnalyses.status, "done"),
      ),
    )
    .orderBy(desc(projectAnalyses.createdAt))
    .limit(1);

  if (!row) {
    return NextResponse.json({ analysis: null });
  }

  return NextResponse.json({ analysis: row });
}

// DELETE /api/projects/[id]/repo-analysis — clear cached analysis
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  await db
    .delete(projectAnalyses)
    .where(eq(projectAnalyses.projectId, id));

  // Also clear the project's fileTree / techStack so they're re-derived on next analysis
  await db
    .update(projects)
    .set({ fileTree: null, techStack: [], updatedAt: new Date() })
    .where(eq(projects.id, id));

  return NextResponse.json({ deleted: true });
}
