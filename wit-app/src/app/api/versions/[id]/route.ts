import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {versions, versionStatusEnum} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {isProjectMember} from "@/lib/testing/entities";
import {
  badRequest,
  forbidden,
  isUuid,
  nonEmptyString,
  notFound,
  optionalText,
  parseEnum,
  readBody,
  unauthorized,
} from "@/lib/testing/validation";
import {
  loadVersionDetail,
  loadVersionRow,
  parseOptionalDate,
} from "@/lib/versions/entities";

// GET /api/versions/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const detail = await loadVersionDetail(id);
  if (!detail) return notFound();
  if (!(await canAccessProject(ctx, detail.projectId))) return forbidden();

  return NextResponse.json(detail);
}

// PATCH /api/versions/[id]
export async function PATCH(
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

  const updates: Record<string, unknown> = {};

  if (body.version !== undefined) {
    const version = nonEmptyString(body.version);
    if (!version) return badRequest("version cannot be empty");
    updates.version = version;
  }

  let nextStatus = existing.status;
  if (body.status !== undefined) {
    const status = parseEnum(body.status, versionStatusEnum.enumValues);
    if (!status) return badRequest("invalid status");
    updates.status = status;
    nextStatus = status;
  }

  if (body.plannedAt !== undefined) {
    const plannedAt = parseOptionalDate(body.plannedAt);
    if (plannedAt === undefined) return badRequest("invalid plannedAt");
    updates.plannedAt = plannedAt;
  }

  if (body.releasedAt !== undefined) {
    const releasedAt = parseOptionalDate(body.releasedAt);
    if (releasedAt === undefined) return badRequest("invalid releasedAt");
    updates.releasedAt = releasedAt;
  }

  if (body.releaseNotes !== undefined) {
    const releaseNotes = optionalText(body.releaseNotes);
    if (releaseNotes === undefined) return badRequest("invalid releaseNotes");
    updates.releaseNotes = releaseNotes;
  }

  if (body.rollbackNote !== undefined) {
    const rollbackNote = optionalText(body.rollbackNote);
    if (rollbackNote === undefined) return badRequest("invalid rollbackNote");
    updates.rollbackNote = rollbackNote;
  }

  if (body.ownerId !== undefined) {
    if (body.ownerId === null) {
      updates.ownerId = null;
    } else {
      if (!isUuid(body.ownerId)) return badRequest("invalid ownerId");
      if (!(await isProjectMember(body.ownerId, existing.projectId))) {
        return badRequest("ownerId is not a project member");
      }
      updates.ownerId = body.ownerId;
    }
  }

  if (Object.keys(updates).length === 0) {
    return badRequest("no updatable fields provided");
  }

  // 状态流转为「已发版」且未显式给出发版时间时，自动补记当前时间
  if (
    nextStatus === "released" &&
    body.releasedAt === undefined &&
    !existing.releasedAt
  ) {
    updates.releasedAt = new Date();
  }

  updates.updatedAt = new Date();
  await db.update(versions).set(updates).where(eq(versions.id, id));

  const detail = await loadVersionDetail(id);
  return NextResponse.json(detail);
}

// DELETE /api/versions/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const existing = await loadVersionRow(id);
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  await db.delete(versions).where(eq(versions.id, id));

  return NextResponse.json({deleted: true});
}
