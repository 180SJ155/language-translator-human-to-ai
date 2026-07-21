/**
 * Converge: detect drift between a spec snapshot and the current implementation state.
 * Triggered after all tasks are done OR manually by the PM.
 *
 * Dimensions:
 *   D1 scope_creep      — new tasks not in snapshot's tasks_summary
 *   D2 coverage_gap     — spec_items in snapshot with no test_case link
 *   D4 unclosed_defects — defects under this requirement that aren't closed
 *   D5 test_decay       — >30% test_cases with last_run_status='failed'
 *
 * (D3 spec_drift requires AI; skipped for now to keep this 0-LLM.)
 */

import {db} from "@/lib/db";
import {
  specSnapshots,
  tasks,
  testCases,
  defects,
  specLinks,
  outputs,
} from "@/lib/db/schema";
import {eq, and, desc, ne} from "drizzle-orm";

export interface DriftFinding {
  code: "D1" | "D2" | "D4" | "D5";
  severity: "error" | "warn";
  location: string;
  detail: string;
  recommendation: string;
}

export interface DriftReport {
  requirementId: string;
  snapshotVersion: number;
  generatedAt: string;
  findings: DriftFinding[];
  overall: "healthy" | "drifted" | "critical";
}

export interface ConvergeInput {
  requirementId: string;
}

interface FrozenTask {
  id: string;
  title: string;
}

interface FrozenSpecItem {
  id: string;
  code: string;
  title: string;
}

export async function runConverge(
  input: ConvergeInput,
): Promise<DriftReport> {
  const {requirementId} = input;

  // 取最新 snapshot
  const [snapshot] = await db
    .select()
    .from(specSnapshots)
    .where(eq(specSnapshots.requirementId, requirementId))
    .orderBy(desc(specSnapshots.version))
    .limit(1);

  if (!snapshot) {
    return {
      requirementId,
      snapshotVersion: 0,
      generatedAt: new Date().toISOString(),
      findings: [
        {
          code: "D2",
          severity: "warn",
          location: "snapshot",
          detail: "该需求尚无 spec_snapshot，无法进行漂移检测",
          recommendation: "先触发一次 compile 流程以冻结 snapshot",
        },
      ],
      overall: "drifted",
    };
  }

  const frozenTasks = (snapshot.tasksSummary as {id?: string; title?: string}[])
    .filter((t) => t && t.id)
    .map((t) => ({id: t.id as string, title: t.title ?? ""})) as FrozenTask[];

  const frozenSpecItems = ((snapshot.specItems as FrozenSpecItem[]) ?? []).filter(
    (si) => si && si.id,
  );

  const findings: DriftFinding[] = [];

  // 取当前 output 下的 tasks
  const [latestOutput] = await db
    .select({id: outputs.id})
    .from(outputs)
    .where(eq(outputs.requirementId, requirementId))
    .orderBy(desc(outputs.createdAt))
    .limit(1);

  if (latestOutput) {
    const currentTasks = await db
      .select({id: tasks.id, title: tasks.title})
      .from(tasks)
      .where(eq(tasks.outputId, latestOutput.id));

    // D1 scope creep: 当前 task 不在 snapshot 里
    const frozenTaskIds = new Set(frozenTasks.map((t) => t.id));
    for (const t of currentTasks) {
      if (!frozenTaskIds.has(t.id)) {
        findings.push({
          code: "D1",
          severity: "warn",
          location: `task:${t.title}`,
          detail: `task "${t.title}" 不在最新 snapshot 中（snapshot 后新增或未重新 compile）`,
          recommendation: "如属新增范围，请重新 compile 以升级 snapshot 版本",
        });
      }
    }
  }

  // D2 coverage gap: snapshot 中 spec_item 当前无 test_case link
  if (frozenSpecItems.length > 0) {
    const linkedSpecItemIds = new Set(
      (await db
        .select({specItemId: specLinks.specItemId})
        .from(specLinks)
        .where(
          and(
            eq(specLinks.requirementId, requirementId),
            eq(specLinks.linkType, "verifies"),
          ),
        )).map((r) => r.specItemId).filter(Boolean) as string[],
    );

    for (const si of frozenSpecItems) {
      if (!linkedSpecItemIds.has(si.id)) {
        findings.push({
          code: "D2",
          severity: "warn",
          location: si.code,
          detail: `spec_item "${si.title}" 当前无任何 test_case 关联`,
          recommendation: "补充测试用例或确认该 spec_item 不再适用",
        });
      }
    }
  }

  // D4 unclosed defects
  const openDefects = await db
    .select({id: defects.id, title: defects.title, status: defects.status})
    .from(defects)
    .where(
      and(
        eq(defects.requirementId, requirementId),
        ne(defects.status, "closed"),
        ne(defects.status, "rejected"),
      ),
    );

  for (const d of openDefects) {
    findings.push({
      code: "D4",
      severity: "error",
      location: `defect:${d.title}`,
      detail: `缺陷 "${d.title}" 状态为 ${d.status}，未关闭`,
      recommendation: "修复并关闭缺陷，或转为 rejected",
    });
  }

  // D5 test decay: failed 比例 > 30%
  const testCaseRows = await db
    .select({lastRunStatus: testCases.lastRunStatus})
    .from(testCases)
    .where(eq(testCases.requirementId, requirementId));

  const total = testCaseRows.length;
  const failed = testCaseRows.filter(
    (r) => r.lastRunStatus === "failed",
  ).length;

  if (total >= 5 && failed / total > 0.3) {
    findings.push({
      code: "D5",
      severity: "warn",
      location: "test_cases",
      detail: `测试用例失败率 ${(failed / total * 100).toFixed(1)}%（${failed}/${total}），超过 30% 阈值`,
      recommendation: "排查失败用例，修复实现或更新用例预期",
    });
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warns = findings.filter((f) => f.severity === "warn").length;
  const overall: DriftReport["overall"] =
    errors > 0 ? "critical" : warns > 0 ? "drifted" : "healthy";

  return {
    requirementId,
    snapshotVersion: snapshot.version,
    generatedAt: new Date().toISOString(),
    findings,
    overall,
  };
}
