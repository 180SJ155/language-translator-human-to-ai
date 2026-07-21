import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  consistencyRuns,
  outputs,
  requirements,
  specItems,
  tasks,
} from "@/lib/db/schema";
import {and, desc, eq} from "drizzle-orm";
import {runConsistencyWithRetry} from "@/lib/spec/run-consistency";
import type {ConsistencyIssue, ConsistencyReport} from "@/lib/ai/prompts";

export const maxDuration = 120;

/**
 * POST /api/requirements/[id]/consistency-runs/retry
 *
 * Manual one-shot retry. Loads latest attempt's issues as fixHints,
 * runs ONE more attempt with trigger='manual'.
 */
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));
  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const [output] = await db
    .select()
    .from(outputs)
    .where(eq(outputs.requirementId, id))
    .orderBy(desc(outputs.createdAt))
    .limit(1);
  if (!output || !output.businessSummary) {
    return NextResponse.json(
      {error: "no business summary to validate"},
      {status: 400},
    );
  }

  // 找最新一次 attempt，把它的 issues 当 fixHints 注入
  const [latestRun] = await db
    .select({
      attemptNo: consistencyRuns.attemptNo,
      aiReport: consistencyRuns.aiReport,
    })
    .from(consistencyRuns)
    .where(eq(consistencyRuns.requirementId, id))
    .orderBy(desc(consistencyRuns.createdAt))
    .limit(1);

  let fixHints: ConsistencyIssue[] = [];
  if (latestRun?.aiReport) {
    const report = latestRun.aiReport as Partial<ConsistencyReport> & {
      issues?: Partial<ConsistencyIssue>[];
    };
    if (Array.isArray(report.issues)) {
      fixHints = report.issues.filter(
        (it): it is ConsistencyIssue =>
          !!it &&
          (it.severity === "error" || it.severity === "warn") &&
          typeof it.message === "string" &&
          typeof it.type === "string",
      );
    }
  }

  // 读回 spec_items
  const items = await db
    .select({
      id: specItems.id,
      code: specItems.code,
      title: specItems.title,
      description: specItems.description,
      acceptanceCriteria: specItems.acceptanceCriteria,
    })
    .from(specItems)
    .where(and(eq(specItems.requirementId, id), eq(specItems.status, "active")));

  // 从 cursorInstructions 读 tasks（保证与 compile 时一致）
  let parsedTasks: Array<{
    id: string;
    title: string;
    content: string;
    acceptanceCriteria?: string[];
  }> = [];
  if (output.cursorInstructions) {
    try {
      const parsed = JSON.parse(output.cursorInstructions);
      parsedTasks = (parsed.tasks ?? []).map(
        (t: {
          id: string;
          title: string;
          content: string;
          acceptanceCriteria?: string[];
        }) => ({
          id: t.id,
          title: t.title,
          content: t.content,
          acceptanceCriteria: t.acceptanceCriteria,
        }),
      );
    } catch {
      // ignore
    }
  }

  const taskSpecItemIds: Record<string, string[]> = {};
  if (parsedTasks.length > 0) {
    const taskRows = await db
      .select({id: tasks.id, specItemIds: tasks.specItemIds})
      .from(tasks)
      .where(eq(tasks.outputId, output.id));
    for (const t of taskRows) {
      if (t.id) taskSpecItemIds[t.id] = (t.specItemIds ?? []) as string[];
    }
  }

  const result = await runConsistencyWithRetry({
    requirementId: id,
    outputId: output.id,
    businessSummary: output.businessSummary,
    tasks: parsedTasks,
    specItems: items.map((it) => ({
      id: it.id,
      code: it.code,
      title: it.title,
      description: it.description,
      acceptanceCriteria: it.acceptanceCriteria,
    })),
    taskSpecItemIds,
    trigger: "manual",
    maxAttempts: 1,
    startingAttemptNo: (latestRun?.attemptNo ?? 0) + 1,
    startingFixHints: fixHints,
  });

  // 把新结果写回 cursorInstructions.consistencyReport（保持向后兼容）
  if (result.finalReport) {
    try {
      const parsed = output.cursorInstructions
        ? JSON.parse(output.cursorInstructions)
        : {tasks: parsedTasks};
      await db
        .update(outputs)
        .set({
          cursorInstructions: JSON.stringify({
            ...parsed,
            consistencyReport: result.finalReport,
          }),
        })
        .where(eq(outputs.id, output.id));
    } catch {
      // non-blocking
    }
  }

  return NextResponse.json({
    attempt: result.attempts[0] ?? null,
    finalStatus: result.finalStatus,
    finalReport: result.finalReport,
  });
}
