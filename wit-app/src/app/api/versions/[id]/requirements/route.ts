import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {versionRequirements} from "@/lib/db/schema";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {
  badRequest,
  conflict,
  forbidden,
  isUuid,
  isUniqueViolation,
  notFound,
  readBody,
  unauthorized,
} from "@/lib/testing/validation";
import {
  loadVersionDetail,
  loadVersionRow,
  requirementBelongsToProject,
} from "@/lib/versions/entities";

// POST /api/versions/[id]/requirements — 关联一个需求到版本
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const existing = await loadVersionRow(id);
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  const body = await readBody(request);
  if (!body) return badRequest("invalid JSON body");

  const requirementId = body.requirementId;
  if (!isUuid(requirementId)) return badRequest("requirementId is required");
  if (!(await requirementBelongsToProject(requirementId, existing.projectId))) {
    return badRequest("requirementId does not belong to project");
  }

  try {
    await db.insert(versionRequirements).values({versionId: id, requirementId});
  } catch (err) {
    if (isUniqueViolation(err)) {
      return conflict("requirement already linked to this version");
    }
    throw err;
  }

  const detail = await loadVersionDetail(id);
  return NextResponse.json(detail, {status: 201});
}
