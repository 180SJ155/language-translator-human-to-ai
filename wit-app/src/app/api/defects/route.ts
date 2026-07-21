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
  specLinks,
  defectSeverityEnum,
  defectPriorityEnum,
  defectStatusEnum,
} from "@/lib/db/schema";
import {and, desc, eq, ilike, or} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {belongsToProject, isProjectMember} from "@/lib/testing/entities";
import {insertWithGeneratedNo} from "@/lib/testing/numbering";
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

const reporter = alias(users, "defect_reporter");
const assignee = alias(users, "defect_assignee");

const CLOSED_STATES = ["closed", "rejected"] as const;

// GET /api/defects?projectId=...&q=&status=&severity=&priority=&assigneeId=&testCaseId=&testRunId=
export async function GET(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  if (!projectId) return badRequest("projectId is required");
  if (!isUuid(projectId)) return badRequest("projectId must be a valid uuid");
  if (!(await canAccessProject(ctx, projectId))) return forbidden();

  const conditions = [eq(defects.projectId, projectId)];

  const status = parseEnum(searchParams.get("status"), defectStatusEnum.enumValues);
  if (searchParams.get("status") && !status) return badRequest("invalid status");
  if (status) conditions.push(eq(defects.status, status));

  const severity = parseEnum(
    searchParams.get("severity"),
    defectSeverityEnum.enumValues,
  );
  if (searchParams.get("severity") && !severity) {
    return badRequest("invalid severity");
  }
  if (severity) conditions.push(eq(defects.severity, severity));

  const priority = parseEnum(
    searchParams.get("priority"),
    defectPriorityEnum.enumValues,
  );
  if (searchParams.get("priority") && !priority) {
    return badRequest("invalid priority");
  }
  if (priority) conditions.push(eq(defects.priority, priority));

  const assigneeId = searchParams.get("assigneeId");
  if (assigneeId) {
    if (!isUuid(assigneeId)) return badRequest("invalid assigneeId");
    conditions.push(eq(defects.assigneeId, assigneeId));
  }

  const testCaseId = searchParams.get("testCaseId");
  if (testCaseId) {
    if (!isUuid(testCaseId)) return badRequest("invalid testCaseId");
    conditions.push(eq(defects.testCaseId, testCaseId));
  }

  const testRunId = searchParams.get("testRunId");
  if (testRunId) {
    if (!isUuid(testRunId)) return badRequest("invalid testRunId");
    conditions.push(eq(defects.testRunId, testRunId));
  }

  const q = nonEmptyString(searchParams.get("q"));
  if (q) {
    const like = `%${q}%`;
    const search = or(ilike(defects.title, like), ilike(defects.defectNo, like));
    if (search) conditions.push(search);
  }

  const rows = await db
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
    .where(and(...conditions))
    .orderBy(desc(defects.createdAt))
    .limit(500);

  return NextResponse.json(rows);
}

// POST /api/defects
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

  const severity =
    body.severity === undefined
      ? "major"
      : parseEnum(body.severity, defectSeverityEnum.enumValues);
  if (!severity) return badRequest("invalid severity");

  const priority =
    body.priority === undefined
      ? "p2"
      : parseEnum(body.priority, defectPriorityEnum.enumValues);
  if (!priority) return badRequest("invalid priority");

  const status =
    body.status === undefined
      ? "open"
      : parseEnum(body.status, defectStatusEnum.enumValues);
  if (!status) return badRequest("invalid status");

  const description = optionalText(body.description);
  if (description === undefined) return badRequest("invalid description");
  const resolution = optionalText(body.resolution);
  if (resolution === undefined) return badRequest("invalid resolution");

  // 关联实体必须属于同一项目
  const refs: {key: string; kind: "requirement" | "task" | "testCase" | "testRun"}[] =
    [
      {key: "requirementId", kind: "requirement"},
      {key: "taskId", kind: "task"},
      {key: "testCaseId", kind: "testCase"},
      {key: "testRunId", kind: "testRun"},
    ];
  const refValues: Record<string, string | null> = {
    requirementId: null,
    taskId: null,
    testCaseId: null,
    testRunId: null,
  };
  for (const {key, kind} of refs) {
    const val = body[key];
    if (val === undefined || val === null) continue;
    if (!isUuid(val)) return badRequest(`invalid ${key}`);
    if (!(await belongsToProject(kind, val, projectId as string))) {
      return badRequest(`${key} does not belong to project`);
    }
    refValues[key] = val;
  }

  let assigneeId: string | null = null;
  if (body.assigneeId !== undefined && body.assigneeId !== null) {
    if (!isUuid(body.assigneeId)) return badRequest("invalid assigneeId");
    if (!(await isProjectMember(body.assigneeId, projectId as string))) {
      return badRequest("assigneeId is not a project member");
    }
    assigneeId = body.assigneeId;
  }

  const closedAt = (CLOSED_STATES as readonly string[]).includes(status)
    ? new Date()
    : null;

  const created = await insertWithGeneratedNo("defect", async (defectNo) => {
    return db.transaction(async (tx) => {
      const [row] = await tx
        .insert(defects)
        .values({
          projectId: projectId as string,
          requirementId: refValues.requirementId,
          taskId: refValues.taskId,
          testCaseId: refValues.testCaseId,
          testRunId: refValues.testRunId,
          defectNo,
          title,
          description,
          severity,
          priority,
          status,
          reporterId: ctx.userId,
          assigneeId,
          resolution,
          closedAt,
        })
        .returning();

      await tx.insert(defectHistory).values({
        defectId: row.id,
        actorId: ctx.userId,
        fromStatus: null,
        toStatus: status,
        comment: nonEmptyString(body.comment) ?? null,
      });

      // spec-kit：若 defect 关联了 test_case，把 test_case 已绑定的 spec_items
      // 自动关联到这个 defect（linkType='discovers'），让 D4 能溯源到具体 spec 条目
      if (refValues.testCaseId && refValues.requirementId) {
        try {
          const verifiesLinks = await tx
            .select({specItemId: specLinks.specItemId})
            .from(specLinks)
            .where(
              and(
                eq(specLinks.testCaseId, refValues.testCaseId),
                eq(specLinks.linkType, "verifies"),
              ),
            );
          const specItemIds = verifiesLinks
            .map((l) => l.specItemId)
            .filter((v): v is string => !!v);
          if (specItemIds.length > 0) {
            await tx.insert(specLinks).values(
              specItemIds.map((specItemId) => ({
                projectId: projectId as string,
                requirementId: refValues.requirementId as string,
                specItemId,
                defectId: row.id,
                linkType: "discovers" as const,
                createdBy: "human",
              })),
            );
          }
        } catch (err) {
          console.warn("[defects] spec_links auto-build failed (non-blocking):", err);
        }
      }

      return row;
    });
  });

  return NextResponse.json(created, {status: 201});
}
