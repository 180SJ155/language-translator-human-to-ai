import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  testCases,
  projects,
  requirements,
  tasks,
  users,
  testCaseTypeEnum,
  testCasePriorityEnum,
  testCaseStatusEnum,
} from "@/lib/db/schema";
import {and, desc, eq, ilike, or} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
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
import {insertWithGeneratedNo} from "@/lib/testing/numbering";
import {isProjectMember} from "@/lib/testing/entities";

interface StepInput {
  action: string;
  expected?: string;
}

/** 校验并归一化测试步骤数组：仅接受 [{action, expected?}]。 */
function parseSteps(value: unknown): StepInput[] | null {
  if (value === undefined || value === null) return [];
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

const listSelection = {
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
};

// GET /api/test-cases?projectId=...&q=&status=&type=&priority=&requirementId=&taskId=
export async function GET(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  if (!projectId) return badRequest("projectId is required");
  if (!isUuid(projectId)) return badRequest("projectId must be a valid uuid");
  if (!(await canAccessProject(ctx, projectId))) return forbidden();

  const conditions = [eq(testCases.projectId, projectId)];

  const status = parseEnum(searchParams.get("status"), testCaseStatusEnum.enumValues);
  if (searchParams.get("status") && !status) {
    return badRequest("invalid status");
  }
  if (status) conditions.push(eq(testCases.status, status));

  const type = parseEnum(searchParams.get("type"), testCaseTypeEnum.enumValues);
  if (searchParams.get("type") && !type) return badRequest("invalid type");
  if (type) conditions.push(eq(testCases.type, type));

  const priority = parseEnum(
    searchParams.get("priority"),
    testCasePriorityEnum.enumValues,
  );
  if (searchParams.get("priority") && !priority) {
    return badRequest("invalid priority");
  }
  if (priority) conditions.push(eq(testCases.priority, priority));

  const requirementId = searchParams.get("requirementId");
  if (requirementId) {
    if (!isUuid(requirementId)) return badRequest("invalid requirementId");
    conditions.push(eq(testCases.requirementId, requirementId));
  }

  const taskId = searchParams.get("taskId");
  if (taskId) {
    if (!isUuid(taskId)) return badRequest("invalid taskId");
    conditions.push(eq(testCases.taskId, taskId));
  }

  const q = nonEmptyString(searchParams.get("q"));
  if (q) {
    const like = `%${q}%`;
    const search = or(ilike(testCases.title, like), ilike(testCases.caseNo, like));
    if (search) conditions.push(search);
  }

  const rows = await db
    .select(listSelection)
    .from(testCases)
    .leftJoin(projects, eq(testCases.projectId, projects.id))
    .leftJoin(requirements, eq(testCases.requirementId, requirements.id))
    .leftJoin(tasks, eq(testCases.taskId, tasks.id))
    .leftJoin(creator, eq(testCases.creatorId, creator.id))
    .leftJoin(assignee, eq(testCases.assigneeId, assignee.id))
    .where(and(...conditions))
    .orderBy(desc(testCases.createdAt))
    .limit(500);

  return NextResponse.json(rows);
}

// POST /api/test-cases
export async function POST(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const body = await readBody(request);
  if (!body) return badRequest("invalid JSON body");

  const projectId = body.projectId;
  if (!isUuid(projectId)) return badRequest("projectId is required");
  if (!(await canAccessProject(ctx, projectId))) return forbidden();

  const title = nonEmptyString(body.title);
  if (!title) return badRequest("title is required");

  const type =
    body.type === undefined
      ? "functional"
      : parseEnum(body.type, testCaseTypeEnum.enumValues);
  if (!type) return badRequest("invalid type");

  const priority =
    body.priority === undefined
      ? "p2"
      : parseEnum(body.priority, testCasePriorityEnum.enumValues);
  if (!priority) return badRequest("invalid priority");

  const status =
    body.status === undefined
      ? "draft"
      : parseEnum(body.status, testCaseStatusEnum.enumValues);
  if (!status) return badRequest("invalid status");

  const steps = parseSteps(body.steps);
  if (steps === null) {
    return badRequest("steps must be an array of {action, expected?}");
  }

  const preconditions = optionalText(body.preconditions);
  if (preconditions === undefined) return badRequest("invalid preconditions");
  const expectedResult = optionalText(body.expectedResult);
  if (expectedResult === undefined) return badRequest("invalid expectedResult");

  // 关联实体必须属于同一项目，防止跨项目 ID 注入
  let requirementId: string | null = null;
  if (body.requirementId !== undefined && body.requirementId !== null) {
    if (!isUuid(body.requirementId)) return badRequest("invalid requirementId");
    const [req] = await db
      .select({projectId: requirements.projectId})
      .from(requirements)
      .where(eq(requirements.id, body.requirementId));
    if (!req || req.projectId !== projectId) {
      return badRequest("requirementId does not belong to project");
    }
    requirementId = body.requirementId;
  }

  let taskId: string | null = null;
  if (body.taskId !== undefined && body.taskId !== null) {
    if (!isUuid(body.taskId)) return badRequest("invalid taskId");
    const [task] = await db
      .select({projectId: tasks.projectId})
      .from(tasks)
      .where(eq(tasks.id, body.taskId));
    if (!task || task.projectId !== projectId) {
      return badRequest("taskId does not belong to project");
    }
    taskId = body.taskId;
  }

  let assigneeId: string | null = null;
  if (body.assigneeId !== undefined && body.assigneeId !== null) {
    if (!isUuid(body.assigneeId)) return badRequest("invalid assigneeId");
    if (!(await isProjectMember(body.assigneeId, projectId))) {
      return badRequest("assigneeId is not a project member");
    }
    assigneeId = body.assigneeId;
  }

  const created = await insertWithGeneratedNo("case", async (caseNo) => {
    const [row] = await db
      .insert(testCases)
      .values({
        projectId,
        requirementId,
        taskId,
        caseNo,
        title,
        type,
        priority,
        status,
        preconditions,
        steps,
        expectedResult,
        creatorId: ctx.userId,
        assigneeId,
      })
      .returning();
    return row;
  });

  return NextResponse.json(created, {status: 201});
}
