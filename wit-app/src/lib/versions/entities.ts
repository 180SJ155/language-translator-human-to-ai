import {db} from "@/lib/db";
import {
  versions,
  versionRequirements,
  versionApprovals,
  requirements,
  projects,
  users,
} from "@/lib/db/schema";
import {asc, eq} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";

/**
 * 解析可空时间戳字段：null / "" 归一为 null，非法值返回 undefined（表示无效）。
 * 接受 ISO 字符串或毫秒时间戳。
 */
export function parseOptionalDate(
  value: unknown,
): Date | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length === 0) return null;
    const date = new Date(trimmed);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  return undefined;
}

/** 加载版本基础行（用于存在性与项目归属校验）。 */
export async function loadVersionRow(id: string) {
  const [row] = await db.select().from(versions).where(eq(versions.id, id));
  return row ?? null;
}

/** 加载版本详情：含项目 / 负责人 / 关联需求 / 审批节点。 */
export async function loadVersionDetail(id: string) {
  const [row] = await db
    .select({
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
    })
    .from(versions)
    .leftJoin(projects, eq(versions.projectId, projects.id))
    .leftJoin(users, eq(versions.ownerId, users.id))
    .where(eq(versions.id, id));

  if (!row) return null;

  const reqs = await db
    .select({
      linkId: versionRequirements.id,
      id: requirements.id,
      title: requirements.title,
      status: requirements.status,
    })
    .from(versionRequirements)
    .leftJoin(
      requirements,
      eq(versionRequirements.requirementId, requirements.id),
    )
    .where(eq(versionRequirements.versionId, id))
    .orderBy(asc(versionRequirements.createdAt));

  const reviewer = alias(users, "va_reviewer");
  const approvals = await db
    .select({
      id: versionApprovals.id,
      reviewerId: versionApprovals.reviewerId,
      reviewerName: reviewer.username,
      status: versionApprovals.status,
      comment: versionApprovals.comment,
      createdAt: versionApprovals.createdAt,
      updatedAt: versionApprovals.updatedAt,
    })
    .from(versionApprovals)
    .leftJoin(reviewer, eq(versionApprovals.reviewerId, reviewer.id))
    .where(eq(versionApprovals.versionId, id))
    .orderBy(asc(versionApprovals.createdAt));

  return {...row, requirements: reqs, approvals};
}

/** 校验需求存在且属于指定项目，防止跨项目关联注入。 */
export async function requirementBelongsToProject(
  requirementId: string,
  projectId: string,
): Promise<boolean> {
  const [row] = await db
    .select({projectId: requirements.projectId})
    .from(requirements)
    .where(eq(requirements.id, requirementId));
  return Boolean(row) && row.projectId === projectId;
}
