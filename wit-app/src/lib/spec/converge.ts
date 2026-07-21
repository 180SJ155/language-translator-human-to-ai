/**
 * Converge: detect drift between a spec snapshot and the current implementation state.
 * Triggered after all tasks are done OR manually by the PM.
 *
 * Dimensions:
 *   D1 scope_creep      — new tasks not in snapshot's tasks_summary
 *   D2 coverage_gap     — spec_items in snapshot with no test_case link
 *   D3 spec_drift       — (AI) business intent vs cursorInstructions semantic drift
 *   D4 unclosed_defects — defects under this requirement that aren't closed
 *   D5 test_decay       — >30% test_cases with last_run_status='failed'
 *
 * D3 is AI-powered and runs separately via runD3Drift; the machine converge
 * (runConverge) stays 0-LLM.
 */

import {db} from "@/lib/db";
import {
  specSnapshots,
  tasks,
  testCases,
  defects,
  specLinks,
  outputs,
  specItems as specItemsTable,
} from "@/lib/db/schema";
import {eq, and, desc, ne} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {d3DriftPrompt, type D3DriftFinding} from "@/lib/ai/prompts";

export interface DriftFinding {
  code: "D1" | "D2" | "D3" | "D4" | "D5";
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

/**
 * Run converge + persist driftReport to the latest output's metadata.
 * Used by the converge API and by defect-close auto-trigger.
 */
export async function runConvergeAndPersist(
  requirementId: string,
): Promise<DriftReport> {
  const report = await runConverge({requirementId});

  const [latestOutput] = await db
    .select({id: outputs.id, metadata: outputs.metadata})
    .from(outputs)
    .where(eq(outputs.requirementId, requirementId))
    .orderBy(desc(outputs.createdAt))
    .limit(1);

  if (latestOutput) {
    const newMetadata = {
      ...(latestOutput.metadata as Record<string, unknown>),
      driftReport: report,
      driftReportGeneratedAt: report.generatedAt,
    };
    await db
      .update(outputs)
      .set({metadata: newMetadata})
      .where(eq(outputs.id, latestOutput.id));
  }

  return report;
}

/**
 * D3 spec_drift — AI-powered semantic drift detection.
 * Compares BDD summary + spec_items against tasks' cursorInstructions,
 * finds business intent that's missing or misaligned in the implementation.
 *
 * Kept separate from runConverge so the machine converge stays 0-LLM
 * (millisecond latency); D3 is explicitly triggered by the user via
 * the "深度检测（AI）" button in the converge panel.
 */
export async function runD3Drift(
  requirementId: string,
): Promise<{findings: DriftFinding[]; raw: D3DriftFinding[]}> {
  const [output] = await db
    .select()
    .from(outputs)
    .where(eq(outputs.requirementId, requirementId))
    .orderBy(desc(outputs.createdAt))
    .limit(1);

  if (!output || !output.businessSummary) {
    return {
      findings: [
        {
          code: "D3",
          severity: "warn",
          location: "bdd_summary",
          detail: "尚无业务确认单，无法做语义漂移检测",
          recommendation: "先完成 clarify → 确认 BDD 流程",
        },
      ],
      raw: [],
    };
  }

  const items = await db
    .select({
      code: specItemsTable.code,
      title: specItemsTable.title,
      description: specItemsTable.description,
    })
    .from(specItemsTable)
    .where(
      and(
        eq(specItemsTable.requirementId, requirementId),
        eq(specItemsTable.status, "active"),
      ),
    );

  let taskList: Array<{id: string; title: string; content: string}> = [];
  if (output.cursorInstructions) {
    try {
      const parsed = JSON.parse(output.cursorInstructions);
      taskList = (parsed.tasks ?? []).map(
        (t: {id: string; title: string; content: string}) => ({
          id: t.id,
          title: t.title,
          content: t.content,
        }),
      );
    } catch {
      // ignore
    }
  }

  const systemMsg = d3DriftPrompt(
    output.businessSummary,
    items.map((i) => ({code: i.code, title: i.title, description: i.description})),
    taskList,
  );

  let aiResponse: string;
  try {
    aiResponse = await chat([
      {role: "system", content: systemMsg},
      {role: "user", content: "请做语义漂移审计。"},
    ]);
  } catch (err) {
    return {
      findings: [
        {
          code: "D3",
          severity: "warn",
          location: "ai",
          detail: `AI 调用失败：${String(err)}`,
          recommendation: "稍后重试，或检查模型服务状态",
        },
      ],
      raw: [],
    };
  }

  const stripped = aiResponse
    .replace(/^```(?:json)?\s*/m, "")
    .replace(/\s*```\s*$/m, "")
    .trim();
  const jsonText = stripped.startsWith("{")
    ? stripped
    : (stripped.match(/\{[\s\S]*\}/)?.[0] ?? "{}");

  let parsedRaw: {findings?: D3DriftFinding[]};
  try {
    parsedRaw = JSON.parse(jsonText);
  } catch {
    return {
      findings: [
        {
          code: "D3",
          severity: "warn",
          location: "ai",
          detail: "AI 返回的 JSON 无法解析",
          recommendation: "重新触发深度检测",
        },
      ],
      raw: [],
    };
  }

  const rawFindings = Array.isArray(parsedRaw.findings) ? parsedRaw.findings : [];
  const findings: DriftFinding[] = rawFindings
    .filter(
      (f): f is D3DriftFinding =>
        !!f && typeof f.scenario === "string" && typeof f.reason === "string",
    )
    .slice(0, 8)
    .map((f) => ({
      code: "D3" as const,
      severity: f.severity === "error" ? "error" : "warn",
      location: f.specCode || f.scenario.slice(0, 30),
      detail: `${f.scenario}：${f.reason}`,
      recommendation: f.recommendation || "—",
    }));

  return {findings, raw: rawFindings};
}
