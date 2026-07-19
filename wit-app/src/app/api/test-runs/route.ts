import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  testRuns,
  testRunCases,
  testCases,
  projects,
  users,
  testRunTypeEnum,
  testRunStatusEnum,
} from "@/lib/db/schema";
import {and, desc, eq, inArray} from "drizzle-orm";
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

// GET /api/test-runs?projectId=...&status=&type=
export async function GET(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  if (!projectId) return badRequest("projectId is required");
  if (!isUuid(projectId)) return badRequest("projectId must be a valid uuid");
  if (!(await canAccessProject(ctx, projectId))) return forbidden();

  const conditions = [eq(testRuns.projectId, projectId)];

  const status = parseEnum(searchParams.get("status"), testRunStatusEnum.enumValues);
  if (searchParams.get("status") && !status) return badRequest("invalid status");
  if (status) conditions.push(eq(testRuns.status, status));

  const type = parseEnum(searchParams.get("type"), testRunTypeEnum.enumValues);
  if (searchParams.get("type") && !type) return badRequest("invalid type");
  if (type) conditions.push(eq(testRuns.type, type));

  const rows = await db
    .select({
      id: testRuns.id,
      projectId: testRuns.projectId,
      projectName: projects.name,
      name: testRuns.name,
      version: testRuns.version,
      type: testRuns.type,
      status: testRuns.status,
      triggeredById: testRuns.triggeredById,
      triggeredByName: users.username,
      startedAt: testRuns.startedAt,
      finishedAt: testRuns.finishedAt,
      totalCount: testRuns.totalCount,
      passedCount: testRuns.passedCount,
      failedCount: testRuns.failedCount,
      blockedCount: testRuns.blockedCount,
      skippedCount: testRuns.skippedCount,
      summary: testRuns.summary,
      createdAt: testRuns.createdAt,
      updatedAt: testRuns.updatedAt,
    })
    .from(testRuns)
    .leftJoin(projects, eq(testRuns.projectId, projects.id))
    .leftJoin(users, eq(testRuns.triggeredById, users.id))
    .where(and(...conditions))
    .orderBy(desc(testRuns.createdAt))
    .limit(200);

  return NextResponse.json(rows);
}

// POST /api/test-runs — 创建批次并关联用例
export async function POST(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const body = await readBody(request);
  if (!body) return badRequest("invalid JSON body");

  const projectId = body.projectId;
  if (!isUuid(projectId)) return badRequest("projectId is required");
  if (!(await canAccessProject(ctx, projectId))) return forbidden();

  const name = nonEmptyString(body.name);
  if (!name) return badRequest("name is required");

  const type =
    body.type === undefined
      ? "manual"
      : parseEnum(body.type, testRunTypeEnum.enumValues);
  if (!type) return badRequest("invalid type");

  const version = optionalText(body.version);
  if (version === undefined) return badRequest("invalid version");

  const summary = optionalText(body.summary);
  if (summary === undefined) return badRequest("invalid summary");

  // caseIds 必填且必须全部属于同项目
  const rawCaseIds = body.caseIds;
  if (!Array.isArray(rawCaseIds) || rawCaseIds.length === 0) {
    return badRequest("caseIds must be a non-empty array");
  }
  const caseIds = Array.from(new Set(rawCaseIds));
  if (!caseIds.every((c) => isUuid(c))) {
    return badRequest("caseIds must be valid uuids");
  }

  const foundCases = await db
    .select({id: testCases.id, projectId: testCases.projectId})
    .from(testCases)
    .where(inArray(testCases.id, caseIds as string[]));

  if (
    foundCases.length !== caseIds.length ||
    foundCases.some((c) => c.projectId !== projectId)
  ) {
    return badRequest("caseIds must all belong to the project");
  }

  const created = await db.transaction(async (tx) => {
    const [run] = await tx
      .insert(testRuns)
      .values({
        projectId: projectId as string,
        name,
        type,
        version,
        summary,
        status: "pending",
        triggeredById: ctx.userId,
        totalCount: caseIds.length,
      })
      .returning();

    await tx.insert(testRunCases).values(
      (caseIds as string[]).map((caseId) => ({
        runId: run.id,
        caseId,
        status: "pending" as const,
      })),
    );

    return run;
  });

  return NextResponse.json(created, {status: 201});
}
