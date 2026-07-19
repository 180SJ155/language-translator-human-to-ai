import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {versionApprovals, approvalStatusEnum} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {
  badRequest,
  forbidden,
  isUuid,
  notFound,
  optionalText,
  parseEnum,
  readBody,
  unauthorized,
} from "@/lib/testing/validation";
import {loadVersionDetail, loadVersionRow} from "@/lib/versions/entities";

// PATCH /api/versions/[id]/approvals/[approvalId] — 审批流转（通过 / 驳回 / 更新意见）
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string; approvalId: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id, approvalId} = await params;
  if (!isUuid(id)) return badRequest("invalid id");
  if (!isUuid(approvalId)) return badRequest("invalid approvalId");

  const existing = await loadVersionRow(id);
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  const [approval] = await db
    .select()
    .from(versionApprovals)
    .where(eq(versionApprovals.id, approvalId));
  if (!approval || approval.versionId !== id) return notFound();

  const body = await readBody(request);
  if (!body) return badRequest("invalid JSON body");

  const updates: Record<string, unknown> = {};

  if (body.status !== undefined) {
    const status = parseEnum(body.status, approvalStatusEnum.enumValues);
    if (!status) return badRequest("invalid status");
    updates.status = status;
  }

  if (body.comment !== undefined) {
    const comment = optionalText(body.comment);
    if (comment === undefined) return badRequest("invalid comment");
    updates.comment = comment;
  }

  if (Object.keys(updates).length === 0) {
    return badRequest("no updatable fields provided");
  }

  updates.updatedAt = new Date();
  await db
    .update(versionApprovals)
    .set(updates)
    .where(eq(versionApprovals.id, approvalId));

  const detail = await loadVersionDetail(id);
  return NextResponse.json(detail);
}
