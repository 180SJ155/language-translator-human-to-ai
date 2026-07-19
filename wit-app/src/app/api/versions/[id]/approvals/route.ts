import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {versions, versionApprovals} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {isProjectMember} from "@/lib/testing/entities";
import {
  badRequest,
  forbidden,
  isUuid,
  notFound,
  optionalText,
  readBody,
  unauthorized,
} from "@/lib/testing/validation";
import {loadVersionDetail, loadVersionRow} from "@/lib/versions/entities";

// POST /api/versions/[id]/approvals — 提交审批（创建一个待处理审批节点）
// 若版本当前为「待审批」，提交后自动流转为「审批中」。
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

  let reviewerId: string = ctx.userId;
  if (body.reviewerId !== undefined && body.reviewerId !== null) {
    if (!isUuid(body.reviewerId)) return badRequest("invalid reviewerId");
    if (!(await isProjectMember(body.reviewerId, existing.projectId))) {
      return badRequest("reviewerId is not a project member");
    }
    reviewerId = body.reviewerId;
  }

  const comment = optionalText(body.comment);
  if (comment === undefined) return badRequest("invalid comment");

  await db
    .insert(versionApprovals)
    .values({versionId: id, reviewerId, status: "pending", comment});

  if (existing.status === "pending") {
    await db
      .update(versions)
      .set({status: "reviewing", updatedAt: new Date()})
      .where(eq(versions.id, id));
  }

  const detail = await loadVersionDetail(id);
  return NextResponse.json(detail, {status: 201});
}
