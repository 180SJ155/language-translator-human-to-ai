import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  versions,
  versionRequirements,
  projects,
  requirements,
  users,
  versionStatusEnum,
} from "@/lib/db/schema";
import {and, desc, eq, ilike, inArray} from "drizzle-orm";
import {
  getAccessContext,
  canAccessProject,
  getAllowedProjectIds,
} from "@/lib/testing/access";
import {isProjectMember} from "@/lib/testing/entities";
import {
  badRequest,
  forbidden,
  isUuid,
  nonEmptyString,
  optionalText,
  parseEnum,
  readBody,
  unauthorized,
} from "@/lib/testing/validation";
import {
  parseOptionalDate,
  requirementBelongsToProject,
} from "@/lib/versions/entities";

const listSelection = {
  id: versions.id,
  projectId: versions.projectId,
  projectName: projects.name,
  version: versions.version,
  status: versions.status,
  ownerId: versions.ownerId,
  ownerName: users.username,
  plannedAt: versions.plannedAt,
  releasedAt: versions.releasedAt,
  releaseNotes: versions.releaseNotes,
  rollbackNote: versions.rollbackNote,
  createdAt: versions.createdAt,
  updatedAt: versions.updatedAt,
};

// GET /api/versions?projectId=...&status=&q=
// projectId 可选：提供则校验该项目权限，缺省时返回用户可访问的全部项目版本。
export async function GET(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {searchParams} = new URL(request.url);
  const conditions = [];

  const projectId = searchParams.get("projectId");
  if (projectId) {
    if (!isUuid(projectId)) return badRequest("projectId must be a valid uuid");
    if (!(await canAccessProject(ctx, projectId))) return forbidden();
    conditions.push(eq(versions.projectId, projectId));
  } else {
    const allowed = await getAllowedProjectIds(ctx);
    if (allowed !== null) {
      if (allowed.length === 0) return NextResponse.json([]);
      conditions.push(inArray(versions.projectId, allowed));
    }
  }

  const statusParam = searchParams.get("status");
  const status = parseEnum(statusParam, versionStatusEnum.enumValues);
  if (statusParam && !status) return badRequest("invalid status");
  if (status) conditions.push(eq(versions.status, status));

  const q = nonEmptyString(searchParams.get("q"));
  if (q) conditions.push(ilike(versions.version, `%${q}%`));

  const rows = await db
    .select(listSelection)
    .from(versions)
    .leftJoin(projects, eq(versions.projectId, projects.id))
    .leftJoin(users, eq(versions.ownerId, users.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(versions.createdAt))
    .limit(500);

  if (rows.length === 0) return NextResponse.json([]);

  // 汇总每个版本的关联需求数量与标题（用于列表「包含需求」列）
  const versionIds = rows.map((r) => r.id);
  const reqRows = await db
    .select({
      versionId: versionRequirements.versionId,
      requirementTitle: requirements.title,
    })
    .from(versionRequirements)
    .leftJoin(
      requirements,
      eq(versionRequirements.requirementId, requirements.id),
    )
    .where(inArray(versionRequirements.versionId, versionIds));

  const byVersion = new Map<string, {count: number; titles: string[]}>();
  for (const r of reqRows) {
    const entry = byVersion.get(r.versionId) ?? {count: 0, titles: []};
    entry.count += 1;
    if (r.requirementTitle) entry.titles.push(r.requirementTitle);
    byVersion.set(r.versionId, entry);
  }

  const result = rows.map((r) => {
    const entry = byVersion.get(r.id);
    return {
      ...r,
      requirementCount: entry?.count ?? 0,
      requirementsText: entry?.titles.join("、") ?? "",
    };
  });

  return NextResponse.json(result);
}

// POST /api/versions
export async function POST(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const body = await readBody(request);
  if (!body) return badRequest("invalid JSON body");

  const projectId = body.projectId;
  if (!isUuid(projectId)) return badRequest("projectId is required");
  if (!(await canAccessProject(ctx, projectId))) return forbidden();

  const version = nonEmptyString(body.version);
  if (!version) return badRequest("version is required");

  const status =
    body.status === undefined
      ? "pending"
      : parseEnum(body.status, versionStatusEnum.enumValues);
  if (!status) return badRequest("invalid status");

  const releaseNotes = optionalText(body.releaseNotes);
  if (releaseNotes === undefined) return badRequest("invalid releaseNotes");

  const rollbackNote = optionalText(body.rollbackNote);
  if (rollbackNote === undefined) return badRequest("invalid rollbackNote");

  const plannedAt = parseOptionalDate(body.plannedAt);
  if (plannedAt === undefined) return badRequest("invalid plannedAt");

  const releasedAt = parseOptionalDate(body.releasedAt);
  if (releasedAt === undefined) return badRequest("invalid releasedAt");

  let ownerId: string = ctx.userId;
  if (body.ownerId !== undefined && body.ownerId !== null) {
    if (!isUuid(body.ownerId)) return badRequest("invalid ownerId");
    if (!(await isProjectMember(body.ownerId, projectId))) {
      return badRequest("ownerId is not a project member");
    }
    ownerId = body.ownerId;
  }

  // 关联需求（可选）：必须全部属于同一项目
  let requirementIds: string[] = [];
  if (body.requirementIds !== undefined && body.requirementIds !== null) {
    if (!Array.isArray(body.requirementIds)) {
      return badRequest("requirementIds must be an array");
    }
    const ids = body.requirementIds;
    for (const rid of ids) {
      if (!isUuid(rid)) return badRequest("invalid requirementId in requirementIds");
      if (!(await requirementBelongsToProject(rid, projectId))) {
        return badRequest("requirementId does not belong to project");
      }
    }
    requirementIds = Array.from(new Set(ids as string[]));
  }

  const [row] = await db
    .insert(versions)
    .values({
      projectId,
      version,
      status,
      ownerId,
      plannedAt,
      releasedAt,
      releaseNotes,
      rollbackNote,
    })
    .returning();

  if (requirementIds.length > 0) {
    await db.insert(versionRequirements).values(
      requirementIds.map((requirementId) => ({
        versionId: row.id,
        requirementId,
      })),
    );
  }

  return NextResponse.json(row, {status: 201});
}
