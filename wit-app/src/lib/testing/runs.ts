import {db} from "@/lib/db";
import {testRuns, testRunCases, testRunStatusEnum} from "@/lib/db/schema";
import {eq} from "drizzle-orm";

/** drizzle 事务执行器类型（与 db.transaction 回调参数一致）。 */
export type TxExecutor = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type RunStatus = (typeof testRunStatusEnum.enumValues)[number];

/** 执行批次合法状态流转：pending→running→passed/failed/aborted。 */
const RUN_TRANSITIONS: Record<RunStatus, RunStatus[]> = {
  pending: ["running", "aborted"],
  running: ["passed", "failed", "aborted"],
  passed: [],
  failed: [],
  aborted: [],
};

export function canTransitionRun(from: RunStatus, to: RunStatus): boolean {
  if (from === to) return true;
  return RUN_TRANSITIONS[from].includes(to);
}

export function isTerminalRunStatus(status: RunStatus): boolean {
  return status === "passed" || status === "failed" || status === "aborted";
}

/**
 * 从 test_run_cases 真实数据重算批次汇总计数，绝不信任客户端提交的汇总值。
 */
export async function recomputeRunCounts(
  tx: TxExecutor,
  runId: string,
): Promise<{
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
}> {
  const rows = await tx
    .select({status: testRunCases.status})
    .from(testRunCases)
    .where(eq(testRunCases.runId, runId));

  const counts = {total: rows.length, passed: 0, failed: 0, blocked: 0, skipped: 0};
  for (const r of rows) {
    if (r.status === "passed") counts.passed += 1;
    else if (r.status === "failed") counts.failed += 1;
    else if (r.status === "blocked") counts.blocked += 1;
    else if (r.status === "skipped") counts.skipped += 1;
  }

  await tx
    .update(testRuns)
    .set({
      totalCount: counts.total,
      passedCount: counts.passed,
      failedCount: counts.failed,
      blockedCount: counts.blocked,
      skippedCount: counts.skipped,
      updatedAt: new Date(),
    })
    .where(eq(testRuns.id, runId));

  return counts;
}
