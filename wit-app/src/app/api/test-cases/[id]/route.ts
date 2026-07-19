import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  testCases,
  projects,
  requirements,
  tasks,
  users,
  defects,
  testCaseTypeEnum,
  testCasePriorityEnum,
  testCaseStatusEnum,
} from "@/lib/db/schema";
import {desc, eq} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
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
import {isProjectMember} from "@/lib/testing/entities";

interface StepInput {
  action: string;
  expected?: string;
}

function parseSteps(value: unknown): StepInput[] | null {
  if (!Array.isArray(value)) return null;
  const result: StepInput[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) return null;
    const action = (item as {action?: unknown}).action;
    const expected = (item as {expected?: unknown}).expected;
    if (typeof action !== "string" || action.trim().length === 0) return null;
    if (expected !== undefined && typeof expected !== "string") return null;
    result.push({
      action: action.trim(),
      ...(expected !== undefined ? {expected: expected.trim()} : {}),
    });
  }
  return result;
}

const creator = alias(users, "tc_creator");
const assignee = alias(users, "tc_assignee");

async function loadCase(id: string) {
  const [row] = await db
    .select({
      id: testCases.id,
      caseNo: testCases.caseNo,
      projectId: testCases.projectId,
      projectName: projects.name,
      requirementId: testCases.requirementId,
      requirementTitle: requirements.title,
      taskId: testCases.taskId,
      taskTitle: tasks.title,
      title: testCases.title,
      type: testCases.type,
      priority: testCases.priority,
      status: testCases.status,
      preconditions: testCases.preconditions,
      steps: testCases.steps,
      expectedResult: testCases.expectedResult,
      creatorId: testCases.creatorId,
      creatorName: creator.username,
      assigneeId: testCases.assigneeId,
      assigneeName: assignee.username,
      createdAt: testCases.createdAt,
      updatedAt: testCases.updatedAt,
    })
    .from(testCases)
    .leftJoin(projects, eq(testCases.projectId, projects.id))
    .leftJoin(requirements, eq(testCases.requirementId, requirements.id))
    .leftJoin(tasks, eq(testCases.taskId, tasks.id))
    .leftJoin(creator, eq(testCases.creatorId, creator.id))
    .leftJoin(assignee, eq(testCases.assigneeId, assignee.id))
    .where(eq(testCases.id, id));
  return row ?? null;
}

// GET /api/test-cases/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const row = await loadCase(id);
  if (!row) return notFound();
  if (!(await canAccessProject(ctx, row.projectId))) return forbidden();

  const relatedDefects = await db
    .select({
      id: defects.id,
      defectNo: defects.defectNo,
      title: defects.title,
      severity: defects.severity,
      priority: defects.priority,
      status: defects.status,
      createdAt: defects.createdAt,
    })
    .from(defects)
    .where(eq(defects.testCaseId, id))
    .orderBy(desc(defects.createdAt));

  return NextResponse.json({...row, defects: relatedDefects});
}

// PATCH /api/test-cases/[id]
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const [existing] = await db
    .select()
    .from(testCases)
    .where(eq(testCases.id, id));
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

  if (body.type !== undefined) {
    const type = parseEnum(body.type, testCaseTypeEnum.enumValues);
    if (!type) return badRequest("invalid type");
    updates.type = type;
  }

  if (body.priority !== undefined) {
    const priority = parseEnum(body.priority, testCasePriorityEnum.enumValues);
    if (!priority) return badRequest("invalid priority");
    updates.priority = priority;
  }

  if (body.status !== undefined) {
    const status = parseEnum(body.status, testCaseStatusEnum.enumValues);
    if (!status) return badRequest("invalid status");
    updates.status = status;
  }

  if (body.preconditions !== undefined) {
    const preconditions = optionalText(body.preconditions);
    if (preconditions === undefined) return badRequest("invalid preconditions");
    updates.preconditions = preconditions;
  }

  if (body.expectedResult !== undefined) {
    const expectedResult = optionalText(body.expectedResult);
    if (expectedResult === undefined) return badRequest("invalid expectedResult");
    updates.expectedResult = expectedResult;
  }

  if (body.steps !== undefined) {
    const steps = parseSteps(body.steps);
    if (steps === null) {
      return badRequest("steps must be an array of {action, expected?}");
    }
    updates.steps = steps;
  }

  if (body.requirementId !== undefined) {
    if (body.requirementId === null) {
      updates.requirementId = null;
    } else {
      if (!isUuid(body.requirementId)) return badRequest("invalid requirementId");
      const [req] = await db
        .select({projectId: requirements.projectId})
        .from(requirements)
        .where(eq(requirements.id, body.requirementId));
      if (!req || req.projectId !== existing.projectId) {
        return badRequest("requirementId does not belong to project");
      }
      updates.requirementId = body.requirementId;
    }
  }

  if (body.taskId !== undefined) {
    if (body.taskId === null) {
      updates.taskId = null;
    } else {
      if (!isUuid(body.taskId)) return badRequest("invalid taskId");
      const [task] = await db
        .select({projectId: tasks.projectId})
        .from(tasks)
        .where(eq(tasks.id, body.taskId));
      if (!task || task.projectId !== existing.projectId) {
        return badRequest("taskId does not belong to project");
      }
      updates.taskId = body.taskId;
    }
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

  if (Object.keys(updates).length === 0) {
    return badRequest("no updatable fields provided");
  }

  updates.updatedAt = new Date();
  await db.update(testCases).set(updates).where(eq(testCases.id, id));

  const row = await loadCase(id);
  return NextResponse.json(row);
}

// DELETE /api/test-cases/[id]
export async function DELETE(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const [existing] = await db
    .select({projectId: testCases.projectId})
    .from(testCases)
    .where(eq(testCases.id, id));
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  await db.delete(testCases).where(eq(testCases.id, id));

  return NextResponse.json({deleted: true});
}
