import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  testRuns,
  testRunCases,
  testCases,
  projects,
  users,
  testRunStatusEnum,
  testRunCaseStatusEnum,
} from "@/lib/db/schema";
import {and, asc, eq} from "drizzle-orm";
import {alias} from "drizzle-orm/pg-core";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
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
  canTransitionRun,
  isTerminalRunStatus,
  recomputeRunCounts,
  type RunStatus,
} from "@/lib/testing/runs";

const executor = alias(users, "trc_executor");

async function loadRunDetail(id: string) {
  const [run] = await db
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
    .where(eq(testRuns.id, id));

  if (!run) return null;

  const runCases = await db
    .select({
      id: testRunCases.id,
      caseId: testRunCases.caseId,
      caseNo: testCases.caseNo,
      caseTitle: testCases.title,
      caseType: testCases.type,
      casePriority: testCases.priority,
      status: testRunCases.status,
      actualResult: testRunCases.actualResult,
      executorId: testRunCases.executorId,
      executorName: executor.username,
      executedAt: testRunCases.executedAt,
      durationMs: testRunCases.durationMs,
      errorMessage: testRunCases.errorMessage,
    })
    .from(testRunCases)
    .leftJoin(testCases, eq(testRunCases.caseId, testCases.id))
    .leftJoin(executor, eq(testRunCases.executorId, executor.id))
    .where(eq(testRunCases.runId, id))
    .orderBy(asc(testRunCases.createdAt));

  return {...run, runCases};
}

// GET /api/test-runs/[id]
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const detail = await loadRunDetail(id);
  if (!detail) return notFound();
  if (!(await canAccessProject(ctx, detail.projectId))) return forbidden();

  return NextResponse.json(detail);
}

interface CaseResultInput {
  runCaseId?: unknown;
  caseId?: unknown;
  status?: unknown;
  actualResult?: unknown;
  durationMs?: unknown;
  errorMessage?: unknown;
}

// PATCH /api/test-runs/[id] — 状态流转 和/或 更新单条用例执行结果
export async function PATCH(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {id} = await params;
  if (!isUuid(id)) return badRequest("invalid id");

  const [existing] = await db.select().from(testRuns).where(eq(testRuns.id, id));
  if (!existing) return notFound();
  if (!(await canAccessProject(ctx, existing.projectId))) return forbidden();

  const body = await readBody(request);
  if (!body) return badRequest("invalid JSON body");

  // ── 校验运行级字段 ──
  const runUpdates: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = nonEmptyString(body.name);
    if (!name) return badRequest("name cannot be empty");
    runUpdates.name = name;
  }

  if (body.version !== undefined) {
    const version = optionalText(body.version);
    if (version === undefined) return badRequest("invalid version");
    runUpdates.version = version;
  }

  if (body.summary !== undefined) {
    const summary = optionalText(body.summary);
    if (summary === undefined) return badRequest("invalid summary");
    runUpdates.summary = summary;
  }

  let nextStatus: RunStatus | undefined;
  if (body.status !== undefined) {
    const status = parseEnum(body.status, testRunStatusEnum.enumValues);
    if (!status) return badRequest("invalid status");
    if (!canTransitionRun(existing.status as RunStatus, status)) {
      return conflict(
        `illegal status transition: ${existing.status} -> ${status}`,
      );
    }
    nextStatus = status;
  }

  // ── 校验单条用例结果 ──
  let caseResult: {
    runCaseId: string;
    status: (typeof testRunCaseStatusEnum.enumValues)[number];
    actualResult: string | null;
    durationMs: number | null;
    errorMessage: string | null;
  } | null = null;

  if (body.caseResult !== undefined) {
    if (typeof body.caseResult !== "object" || body.caseResult === null) {
      return badRequest("invalid caseResult");
    }
    const input = body.caseResult as CaseResultInput;

    const crStatus = parseEnum(input.status, testRunCaseStatusEnum.enumValues);
    if (!crStatus) return badRequest("invalid caseResult.status");

    // 通过 runCaseId 或 caseId 定位关联记录（均需属于本批次）
    let runCaseRow: {id: string} | undefined;
    if (input.runCaseId !== undefined) {
      if (!isUuid(input.runCaseId)) return badRequest("invalid runCaseId");
      [runCaseRow] = await db
        .select({id: testRunCases.id})
        .from(testRunCases)
        .where(
          and(
            eq(testRunCases.id, input.runCaseId),
            eq(testRunCases.runId, id),
          ),
        );
    } else if (input.caseId !== undefined) {
      if (!isUuid(input.caseId)) return badRequest("invalid caseId");
      [runCaseRow] = await db
        .select({id: testRunCases.id})
        .from(testRunCases)
        .where(
          and(eq(testRunCases.caseId, input.caseId), eq(testRunCases.runId, id)),
        );
    } else {
      return badRequest("caseResult requires runCaseId or caseId");
    }

    if (!runCaseRow) {
      return badRequest("case does not belong to this run");
    }

    const actualResult = optionalText(input.actualResult);
    if (actualResult === undefined) return badRequest("invalid actualResult");
    const errorMessage = optionalText(input.errorMessage);
    if (errorMessage === undefined) return badRequest("invalid errorMessage");

    let durationMs: number | null = null;
    if (input.durationMs !== undefined && input.durationMs !== null) {
      if (
        typeof input.durationMs !== "number" ||
        !Number.isFinite(input.durationMs) ||
        input.durationMs < 0
      ) {
        return badRequest("invalid durationMs");
      }
      durationMs = Math.round(input.durationMs);
    }

    caseResult = {
      runCaseId: runCaseRow.id,
      status: crStatus,
      actualResult,
      durationMs,
      errorMessage,
    };
  }

  const statusChanged =
    nextStatus !== undefined && nextStatus !== existing.status;

  if (
    isTerminalRunStatus(existing.status as RunStatus) &&
    (Object.keys(runUpdates).length > 0 || statusChanged || caseResult !== null)
  ) {
    return conflict("terminal test run cannot be modified");
  }

  if (
    Object.keys(runUpdates).length === 0 &&
    !statusChanged &&
    caseResult === null
  ) {
    return badRequest("no updatable fields provided");
  }

  await db.transaction(async (tx) => {
    if (caseResult) {
      await tx
        .update(testRunCases)
        .set({
          status: caseResult.status,
          actualResult: caseResult.actualResult,
          durationMs: caseResult.durationMs,
          errorMessage: caseResult.errorMessage,
          executorId: ctx.userId,
          executedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(testRunCases.id, caseResult.runCaseId));
    }

    if (statusChanged && nextStatus !== undefined) {
      runUpdates.status = nextStatus;
      if (nextStatus === "running" && !existing.startedAt) {
        runUpdates.startedAt = new Date();
      }
      if (isTerminalRunStatus(nextStatus)) {
        runUpdates.finishedAt = new Date();
      }
    }

    if (Object.keys(runUpdates).length > 0) {
      runUpdates.updatedAt = new Date();
      await tx.update(testRuns).set(runUpdates).where(eq(testRuns.id, id));
    }

    // 服务端从真实用例结果重算汇总，绝不信任客户端
    await recomputeRunCounts(tx, id);
  });

  const detail = await loadRunDetail(id);
  return NextResponse.json(detail);
}
