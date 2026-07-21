/**
 * Consistency runner: orchestrates machine validation + AI consistency check
 * with retry chain. Each attempt is persisted as a consistency_runs row.
 *
 * Retry policy: max 2 retries (3 attempts total). On non-pass AI result,
 * retry with prior issues injected as fixHints.
 */

import {db} from "@/lib/db";
import {consistencyRuns, outputs} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {
  consistencyPrompt,
  type ConsistencyIssue,
  type ConsistencyReport,
} from "@/lib/ai/prompts";
import {
  runMachineValidation,
  type MachineValidationInput,
  type MachineValidationReport,
} from "./machine-validate";

const MAX_ATTEMPTS = 3;

export interface ConsistencyRunInput {
  requirementId: string;
  outputId: string;
  businessSummary: string;
  tasks: Array<{
    id: string;
    title: string;
    content: string;
    acceptanceCriteria?: string[];
  }>;
  specItems?: MachineValidationInput["specItems"];
  testCases?: MachineValidationInput["testCases"];
  specLinks?: MachineValidationInput["specLinks"];
  taskSpecItemIds?: Record<string, string[]>;
}

export interface ConsistencyAttempt {
  attemptNo: number;
  machineReport: MachineValidationReport;
  aiReport: ConsistencyReport | null;
  status: "passed" | "warned" | "failed" | "aborted";
  durationMs: number;
  error?: string;
}

export interface ConsistencyRunResult {
  attempts: ConsistencyAttempt[];
  finalStatus: "passed" | "warned" | "failed";
  finalReport: ConsistencyReport | null;
}

function parseAIReport(raw: string): ConsistencyReport {
  const stripped = raw
    .replace(/^```(?:json)?\s*/m, "")
    .replace(/\s*```\s*$/m, "")
    .trim();
  const jsonText = stripped.startsWith("{")
    ? stripped
    : (stripped.match(/\{[\s\S]*\}/)?.[0] ?? "{}");
  const parsed = JSON.parse(jsonText) as Partial<ConsistencyReport> & {
    issues?: Partial<ConsistencyIssue>[];
  };

  const overall =
    parsed.overall === "pass" || parsed.overall === "warn" || parsed.overall === "fail"
      ? parsed.overall
      : "warn";
  const issues: ConsistencyIssue[] = Array.isArray(parsed.issues)
    ? parsed.issues.filter(
        (it: Partial<ConsistencyIssue>): it is ConsistencyIssue =>
          !!it &&
          typeof it.message === "string" &&
          typeof it.severity === "string" &&
          typeof it.type === "string",
      )
    : [];

  return {
    overall,
    score: typeof parsed.score === "number" ? parsed.score : 0,
    covered: Array.isArray(parsed.covered) ? parsed.covered : [],
    uncovered: Array.isArray(parsed.uncovered) ? parsed.uncovered : [],
    issues,
    summary: typeof parsed.summary === "string" ? parsed.summary : "",
  };
}

function statusFromOverall(overall: "pass" | "warn" | "fail"): "passed" | "warned" | "failed" {
  if (overall === "pass") return "passed";
  if (overall === "warn") return "warned";
  return "failed";
}

export async function runConsistencyWithRetry(
  input: ConsistencyRunInput,
): Promise<ConsistencyRunResult> {
  const machineReport = runMachineValidation({
    specItems: input.specItems ?? [],
    tasks: input.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      acceptanceCriteria:
        t.acceptanceCriteria?.map((c) => ({text: c})) ?? [],
      specItemIds: input.taskSpecItemIds?.[t.id],
    })),
    testCases: input.testCases ?? [],
    specLinks: input.specLinks ?? [],
  });

  const attempts: ConsistencyAttempt[] = [];
  let lastFixHints: ConsistencyIssue[] = [];
  let finalReport: ConsistencyReport | null = null;
  let finalStatus: "passed" | "warned" | "failed" = "failed";

  for (let attemptNo = 1; attemptNo <= MAX_ATTEMPTS; attemptNo++) {
    const startedAt = Date.now();

    const aiTask = (async () => {
      const systemMsg = consistencyPrompt(
        input.businessSummary,
        input.tasks,
        {
          specItems: input.specItems,
          testCases: input.testCases?.map((tc) => ({
            title: tc.title,
            expectedResult: undefined,
          })),
          machineReport: {
            errors: machineReport.summary.errors,
            warns: machineReport.summary.warns,
            rules: machineReport.rules,
          },
          fixHints: attemptNo > 1 ? lastFixHints : undefined,
        },
      );
      const aiResponse = await chat([
        {role: "system", content: systemMsg},
        {role: "user", content: "请审查一致性。"},
      ]);
      return parseAIReport(aiResponse);
    })();

    let aiReport: ConsistencyReport | null = null;
    let status: ConsistencyAttempt["status"] = "failed";
    let error: string | undefined;

    try {
      aiReport = await aiTask;
      status = statusFromOverall(aiReport.overall);
    } catch (err) {
      error = String(err);
      console.error(`[consistency] attempt ${attemptNo} failed:`, err);
    }

    const durationMs = Date.now() - startedAt;

    const attempt: ConsistencyAttempt = {
      attemptNo,
      machineReport,
      aiReport,
      status,
      durationMs,
      error,
    };
    attempts.push(attempt);

    await db.insert(consistencyRuns).values({
      requirementId: input.requirementId,
      outputId: input.outputId,
      attemptNo,
      trigger: attemptNo === 1 ? "compile" : "retry",
      machineReport: machineReport as never,
      aiReport: (aiReport as unknown) ?? null,
      fixHints: (attemptNo > 1 ? lastFixHints : []) as never,
      status,
      durationMs,
      error: error ?? null,
      completedAt: new Date(),
    });

    if (aiReport) {
      finalReport = aiReport;
      finalStatus = status;
      if (aiReport.overall === "pass") break;
      lastFixHints = aiReport.issues.filter(
        (it) => it.severity === "error" || it.severity === "warn",
      );
    } else if (attemptNo === MAX_ATTEMPTS) {
      // AI 三次都失败，把 machine report 作为兜底结果
      finalStatus = machineReport.summary.errors > 0 ? "failed" : "warned";
    }
  }

  // 把最新一次 run id 写到 outputs.latestConsistencyRunId
  const [latest] = await db
    .select({id: consistencyRuns.id})
    .from(consistencyRuns)
    .where(eq(consistencyRuns.outputId, input.outputId))
    .orderBy(desc(consistencyRuns.createdAt))
    .limit(1);
  if (latest) {
    await db
      .update(outputs)
      .set({latestConsistencyRunId: latest.id})
      .where(eq(outputs.id, input.outputId));
  }

  return {attempts, finalStatus, finalReport};
}
