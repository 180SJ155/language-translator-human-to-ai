import {describe, it, expect, vi} from "vitest";

// runs.ts 顶层 `import {db} from "@/lib/db"` 会在模块加载时建立 postgres 连接，
// 这里 mock 掉以保证测试是纯逻辑、不触碰真实数据库 / 环境变量。
vi.mock("@/lib/db", () => ({db: {}}));

import {
  canTransitionRun,
  isTerminalRunStatus,
  recomputeRunCounts,
  type RunStatus,
  type TxExecutor,
} from "@/lib/testing/runs";

const ALL_STATUSES: RunStatus[] = [
  "pending",
  "running",
  "passed",
  "failed",
  "aborted",
];

describe("canTransitionRun", () => {
  it("allows the documented legal transitions", () => {
    expect(canTransitionRun("pending", "running")).toBe(true);
    expect(canTransitionRun("pending", "aborted")).toBe(true);
    expect(canTransitionRun("running", "passed")).toBe(true);
    expect(canTransitionRun("running", "failed")).toBe(true);
    expect(canTransitionRun("running", "aborted")).toBe(true);
  });

  it("treats a no-op (same status) transition as allowed", () => {
    for (const s of ALL_STATUSES) {
      expect(canTransitionRun(s, s)).toBe(true);
    }
  });

  it("rejects skipping the running stage", () => {
    expect(canTransitionRun("pending", "passed")).toBe(false);
    expect(canTransitionRun("pending", "failed")).toBe(false);
  });

  it("rejects any transition out of a terminal status", () => {
    const terminals: RunStatus[] = ["passed", "failed", "aborted"];
    for (const from of terminals) {
      for (const to of ALL_STATUSES) {
        if (from === to) continue;
        expect(canTransitionRun(from, to)).toBe(false);
      }
    }
  });

  it("rejects moving backwards from running to pending", () => {
    expect(canTransitionRun("running", "pending")).toBe(false);
  });
});

describe("isTerminalRunStatus", () => {
  it("returns true only for terminal statuses", () => {
    expect(isTerminalRunStatus("passed")).toBe(true);
    expect(isTerminalRunStatus("failed")).toBe(true);
    expect(isTerminalRunStatus("aborted")).toBe(true);
  });

  it("returns false for non-terminal statuses", () => {
    expect(isTerminalRunStatus("pending")).toBe(false);
    expect(isTerminalRunStatus("running")).toBe(false);
  });
});

type RunCaseStatus = "pending" | "running" | "passed" | "failed" | "blocked" | "skipped";

/**
 * 构造一个链式 drizzle 事务替身：
 * - select().from().where() 解析为给定的用例状态行
 * - update().set().where() 捕获写回 testRuns 的字段
 */
function makeFakeTx(statuses: RunCaseStatus[]) {
  const captured: {setValue?: Record<string, unknown>} = {};
  const rows = statuses.map((status) => ({status}));
  const tx = {
    select: () => ({
      from: () => ({
        where: async () => rows,
      }),
    }),
    update: () => ({
      set: (value: Record<string, unknown>) => {
        captured.setValue = value;
        return {where: async () => undefined};
      },
    }),
  };
  return {tx: tx as unknown as TxExecutor, captured};
}

describe("recomputeRunCounts", () => {
  it("aggregates counts from the real run-case rows", async () => {
    const {tx} = makeFakeTx([
      "passed",
      "passed",
      "failed",
      "blocked",
      "skipped",
      "pending",
      "running",
    ]);

    const result = await recomputeRunCounts(tx, "run-1");

    expect(result).toEqual({
      total: 7,
      passed: 2,
      failed: 1,
      blocked: 1,
      skipped: 1,
    });
    // 非终态（pending/running）计入 total 但不计入任何结果桶
    expect(result.passed + result.failed + result.blocked + result.skipped).toBe(5);
  });

  it("returns all-zero counts for an empty run", async () => {
    const {tx} = makeFakeTx([]);
    const result = await recomputeRunCounts(tx, "run-empty");
    expect(result).toEqual({total: 0, passed: 0, failed: 0, blocked: 0, skipped: 0});
  });

  it("writes the recomputed counts back to testRuns", async () => {
    const {tx, captured} = makeFakeTx(["passed", "failed", "failed"]);
    await recomputeRunCounts(tx, "run-2");

    expect(captured.setValue).toMatchObject({
      totalCount: 3,
      passedCount: 1,
      failedCount: 2,
      blockedCount: 0,
      skippedCount: 0,
    });
    expect(captured.setValue?.updatedAt).toBeInstanceOf(Date);
  });
});
