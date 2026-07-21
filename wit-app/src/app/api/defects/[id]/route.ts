import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  defects,
  defectHistory,
  projects,
  requirements,
  tasks,
  testCases,
  testRuns,
  users,
  defectSeverityEnum,
  defectPriorityEnum,
  defectStatusEnum,
} from "@/lib/db/schema";
import {asc, eq, and, ne} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {
  belongsToProject,
  isProjectMember,
  type RelatedEntityKind,
} from "@/lib/testing/entities";
import {
  badRequest,
  conflict,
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
  canTransitionDefect,
  type DefectStatus,
} from "@/lib/testing/defects";
import {runConvergeAndPersist} from "@/lib/spec/converge";

const reporter = alias(users, "defect_reporter");
const assignee = alias(users, "defect_assignee");
const actor = alias(users, "history_actor");

const CLOSED_STATES = ["closed", "rejected"] as const;

async function loadDefect(id: string) {
  const [row] = await db
    .select({
      id: defects.id,
      defectNo: defects.defectNo,
      projectId: defects.projectId,
      projectName: projects.name,
      requirementId: defects.requirementId,
      requirementTitle: requirements.title,
      taskId: defects.taskId,
      taskTitle: tasks.title,
      testCaseId: defects.testCaseId,
      testCaseNo: testCases.caseNo,
      testCaseTitle: testCases.title,
      testRunId: defects.testRunId,
      testRunName: testRuns.name,
      title: defects.title,
      description: defects.description,
      severity: defects.severity,
      priority: defects.priority,
      status: defects.status,
      reporterId: defects.reporterId,
      reporterName: reporter.username,
      assigneeId: defects.assigneeId,
      assigneeName: assignee.username,
      resolution: defects.resolution,
      createdAt: defects.createdAt,
      updatedAt: defects.updatedAt,
      closedAt: defects.closedAt,
    })
    .from(defects)
    .leftJoin(projects, eq(defects.projectId, projects.id))
    .leftJoin(requirements, eq(defects.requirementId, requirements.id))
    .leftJoin(tasks, eq(defects.taskId, tasks.id))
    .leftJoin(testCases, eq(defects.testCaseId, testCases.id))
    .leftJoin(testRuns, eq(defects.testRunId, testRuns.id))
    .leftJoin(reporter, eq(defects.reporterId, reporter.id))
    .leftJoin(assignee, eq(defects.assigneeId, assignee.id))
    .where(eq(defects.id, id));
  return row ?? null;
}

async function loadHistory(defectId: string) {
  return db
    .select({
      id: defectHistory.id,
      fromStatus: defectHistory.fromStatus,
      toStatus: defectHistory.toStatus,
      comment: defectHistory.comment,
      actorId: defectHistory.actorId,
      actorName: actor.username,
      createdAt: defectHistory.createdAt,
    })
    .from(defectHistory)
    .leftJoin(actor, eq(defectHistory.actorId, actor.id))
    .where(eq(defectHistory.defectId, defectId))
    .orderBy(asc(defectHistory.createdAt));
}

// GET /api/defects/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const row = await loadDefect(id);
  if (!row) return notFound();
  if (!(await canAccessProject(ctx, row.projectId))) return forbidden();

  const history = await loadHistory(id);
  return NextResponse.json({...row, history});
}

// PATCH /api/defects/[id]
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const [existing] = await db.select().from(defects).where(eq(defects.id, id));
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  const body = await readBody(request);
  if (!body) return badRequest("invalid JSON body");

  const updates: Record<string, unknown> = {};

  if (body.title !== undefined) {
    const title = nonEmptyString(body.title);
    if (!title) return badRequest("title cannot be empty");
    updates.title = title;
  }

  if (body.description !== undefined) {
    const description = optionalText(body.description);
    if (description === undefined) return badRequest("invalid description");
    updates.description = description;
  }

  if (body.resolution !== undefined) {
    const resolution = optionalText(body.resolution);
    if (resolution === undefined) return badRequest("invalid resolution");
    updates.resolution = resolution;
  }

  if (body.severity !== undefined) {
    const severity = parseEnum(body.severity, defectSeverityEnum.enumValues);
    if (!severity) return badRequest("invalid severity");
    updates.severity = severity;
  }

  if (body.priority !== undefined) {
    const priority = parseEnum(body.priority, defectPriorityEnum.enumValues);
    if (!priority) return badRequest("invalid priority");
    updates.priority = priority;
  }

  if (body.assigneeId !== undefined) {
    if (body.assigneeId === null) {
      updates.assigneeId = null;
    } else {
      if (!isUuid(body.assigneeId)) return badRequest("invalid assigneeId");
      if (!(await isProjectMember(body.assigneeId, existing.projectId))) {
        return badRequest("assigneeId is not a project member");
      }
      updates.assigneeId = body.assigneeId;
    }
  }

  // 关联实体变更需属于同项目
  const refs: {key: string; kind: RelatedEntityKind}[] = [
    {key: "requirementId", kind: "requirement"},
    {key: "taskId", kind: "task"},
    {key: "testCaseId", kind: "testCase"},
    {key: "testRunId", kind: "testRun"},
  ];
  for (const {key, kind} of refs) {
    if (body[key] === undefined) continue;
    if (body[key] === null) {
      updates[key] = null;
      continue;
    }
    if (!isUuid(body[key])) return badRequest(`invalid ${key}`);
    if (!(await belongsToProject(kind, body[key] as string, existing.projectId))) {
      return badRequest(`${key} does not belong to project`);
    }
    updates[key] = body[key];
  }

  // 状态流转
  let nextStatus: (typeof defectStatusEnum.enumValues)[number] | undefined;
  if (body.status !== undefined) {
    const status = parseEnum(body.status, defectStatusEnum.enumValues);
    if (!status) return badRequest("invalid status");
    if (
      !canTransitionDefect(
        existing.status as DefectStatus,
        status as DefectStatus,
      )
    ) {
      return conflict(
        `illegal status transition: ${existing.status} -> ${status}`,
      );
    }
    nextStatus = status;
  }

  const comment = nonEmptyString(body.comment) ?? null;

  if (Object.keys(updates).length === 0 && nextStatus === undefined) {
    return badRequest("no updatable fields provided");
  }

  await db.transaction(async (tx) => {
    if (nextStatus !== undefined && nextStatus !== existing.status) {
      updates.status = nextStatus;
      if ((CLOSED_STATES as readonly string[]).includes(nextStatus)) {
        updates.closedAt = new Date();
      } else if (nextStatus === "reopened") {
        updates.closedAt = null;
      }
      await tx.insert(defectHistory).values({
        defectId: id,
        actorId: ctx.userId,
        fromStatus: existing.status,
        toStatus: nextStatus,
        comment,
      });
    }

    if (Object.keys(updates).length > 0) {
      updates.updatedAt = new Date();
      await tx.update(defects).set(updates).where(eq(defects.id, id));
    }
  });

  const row = await loadDefect(id);
  const history = await loadHistory(id);

  // spec-kit：若 defect 刚关闭/拒绝，且同 requirement 下已无其他 open 缺陷，
  // 自动跑一次 converge（0 LLM），把 driftReport 刷新到 outputs.metadata。
  // 非阻塞，失败不影响 defect 关闭本身。
  if (
    nextStatus &&
    (CLOSED_STATES as readonly string[]).includes(nextStatus) &&
    row.requirementId
  ) {
    try {
      const remainingOpen = await db
        .select({id: defects.id})
        .from(defects)
        .where(
          and(
            eq(defects.requirementId, row.requirementId),
            ne(defects.status, "closed"),
            ne(defects.status, "rejected"),
          ),
        );
      if (remainingOpen.length === 0) {
        await runConvergeAndPersist(row.requirementId).catch((err) =>
          console.warn("[defects] auto-converge failed (non-blocking):", err),
        );
      }
    } catch (err) {
      console.warn("[defects] auto-converge check failed (non-blocking):", err);
    }
  }

  return NextResponse.json({...row, history});
}

// DELETE /api/defects/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const [existing] = await db
    .select({projectId: defects.projectId})
    .from(defects)
    .where(eq(defects.id, id));
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  await db.delete(defects).where(eq(defects.id, id));

  return NextResponse.json({deleted: true});
}
