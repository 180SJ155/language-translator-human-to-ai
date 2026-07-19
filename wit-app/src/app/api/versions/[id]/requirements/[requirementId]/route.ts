import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {versionRequirements} from "@/lib/db/schema";
import {and, eq} from "drizzle-orm";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {
  badRequest,
  forbidden,
  isUuid,
  notFound,
  unauthorized,
} from "@/lib/testing/validation";
import {loadVersionDetail, loadVersionRow} from "@/lib/versions/entities";

// DELETE /api/versions/[id]/requirements/[requirementId] — 移除版本-需求关联
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string; requirementId: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id, requirementId} = await params;
  if (!isUuid(id)) return badRequest("invalid id");
  if (!isUuid(requirementId)) return badRequest("invalid requirementId");

  const existing = await loadVersionRow(id);
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  await db
    .delete(versionRequirements)
    .where(
      and(
        eq(versionRequirements.versionId, id),
        eq(versionRequirements.requirementId, requirementId),
      ),
    );

  const detail = await loadVersionDetail(id);
  return NextResponse.json(detail);
}
