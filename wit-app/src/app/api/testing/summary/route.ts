import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  testCases,
  testRuns,
  testRunCases,
  defects,
  users,
  testCaseStatusEnum,
  testCaseTypeEnum,
  testCasePriorityEnum,
  testRunCaseStatusEnum,
  defectStatusEnum,
  defectSeverityEnum,
} from "@/lib/db/schema";
import {and, desc, eq, inArray, sql} from "drizzle-orm";
import {getAccessContext, canAccessProject} from "@/lib/testing/access";
import {badRequest, forbidden, isUuid, unauthorized} from "@/lib/testing/validation";

const OPEN_DEFECT_STATES = ["open", "in_progress", "reopened"] as const;

function zeroCounts<T extends string>(keys: readonly T[]): Record<T, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<T, number>;
}

// GET /api/testing/summary?projectId=...
export async function GET(request: Request) {
  const ctx = await getAccessContext();
  if (!ctx) return unauthorized();

  const {searchParams} = new URL(request.url);
  const projectId = searchParams.get("projectId");
  if (!projectId) return badRequest("projectId is required");
  if (!isUuid(projectId)) return badRequest("projectId must be a valid uuid");
  if (!(await canAccessProject(ctx, projectId))) return forbidden();

  // ── 用例统计 ──
  const caseRows = await db
    .select({
      status: testCases.status,
      type: testCases.type,
      priority: testCases.priority,
    })
    .from(testCases)
    .where(eq(testCases.projectId, projectId));

  const caseByStatus = zeroCounts(testCaseStatusEnum.enumValues);
  const caseByType = zeroCounts(testCaseTypeEnum.enumValues);
  const caseByPriority = zeroCounts(testCasePriorityEnum.enumValues);
  for (const c of caseRows) {
    caseByStatus[c.status] += 1;
    caseByType[c.type] += 1;
    caseByPriority[c.priority] += 1;
  }

  // ── 执行结果统计（跨全部批次的真实用例结果）──
  const execRows = await db
    .select({
      status: testRunCases.status,
      count: sql<number>`count(*)::int`,
    })
    .from(testRunCases)
    .innerJoin(testRuns, eq(testRunCases.runId, testRuns.id))
    .where(eq(testRuns.projectId, projectId))
    .groupBy(testRunCases.status);

  const execByStatus = zeroCounts(testRunCaseStatusEnum.enumValues);
  let execTotal = 0;
  for (const r of execRows) {
    execByStatus[r.status] = r.count;
    execTotal += r.count;
  }
  const passRate =
    execTotal > 0 ? Math.round((execByStatus.passed / execTotal) * 100) : 0;

  // ── 最近批次 ──
  const recentRuns = await db
    .select({
      id: testRuns.id,
      name: testRuns.name,
      type: testRuns.type,
      status: testRuns.status,
      version: testRuns.version,
      triggeredByName: users.username,
      totalCount: testRuns.totalCount,
      passedCount: testRuns.passedCount,
      failedCount: testRuns.failedCount,
      blockedCount: testRuns.blockedCount,
      skippedCount: testRuns.skippedCount,
      startedAt: testRuns.startedAt,
      finishedAt: testRuns.finishedAt,
      createdAt: testRuns.createdAt,
    })
    .from(testRuns)
    .leftJoin(users, eq(testRuns.triggeredById, users.id))
    .where(eq(testRuns.projectId, projectId))
    .orderBy(desc(testRuns.createdAt))
    .limit(5);

  const [runTotalRow] = await db
    .select({count: sql<number>`count(*)::int`})
    .from(testRuns)
    .where(eq(testRuns.projectId, projectId));

  // ── 缺陷统计 ──
  const defectStatusRows = await db
    .select({status: defects.status, count: sql<number>`count(*)::int`})
    .from(defects)
    .where(eq(defects.projectId, projectId))
    .groupBy(defects.status);

  const defectByStatus = zeroCounts(defectStatusEnum.enumValues);
  let defectTotal = 0;
  for (const r of defectStatusRows) {
    defectByStatus[r.status] = r.count;
    defectTotal += r.count;
  }

  const openSeverityRows = await db
    .select({severity: defects.severity, count: sql<number>`count(*)::int`})
    .from(defects)
    .where(
      and(
        eq(defects.projectId, projectId),
        inArray(defects.status, [...OPEN_DEFECT_STATES]),
      ),
    )
    .groupBy(defects.severity);

  const openBySeverity = zeroCounts(defectSeverityEnum.enumValues);
  let openDefectTotal = 0;
  for (const r of openSeverityRows) {
    openBySeverity[r.severity] = r.count;
    openDefectTotal += r.count;
  }

  return NextResponse.json({
    projectId,
    cases: {
      total: caseRows.length,
      byStatus: caseByStatus,
      byType: caseByType,
      byPriority: caseByPriority,
    },
    execution: {
      total: execTotal,
      passed: execByStatus.passed,
      failed: execByStatus.failed,
      blocked: execByStatus.blocked,
      skipped: execByStatus.skipped,
      pending: execByStatus.pending,
      running: execByStatus.running,
      passRate,
    },
    runs: {
      total: runTotalRow?.count ?? 0,
      recent: recentRuns,
    },
    defects: {
      total: defectTotal,
      open: openDefectTotal,
      byStatus: defectByStatus,
      openBySeverity,
    },
  });
}
