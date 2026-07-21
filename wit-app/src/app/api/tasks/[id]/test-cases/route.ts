import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  tasks,
  testCases as testCasesTable,
  outputs,
  specLinks,
} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {testCasePrompt} from "@/lib/ai/prompts";

export const maxDuration = 120;

interface DraftTestCase {
  title: string;
  steps: string;
  expected: string;
  done?: boolean;
}

function randomShortId(len = 6): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < len; i++) {
    s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

function buildCaseNo(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `TC-${ymd}-${randomShortId()}`;
}

/**
 * POST /api/tasks/[id]/test-cases
 *
 * Generate test cases from a task's acceptance criteria via AI.
 * Dual-write:
 *   - tasks.testCases jsonb  (legacy field, backward compat)
 *   - test_cases table       (canonical storage going forward, status='draft', source='ai_drafted')
 * Also creates spec_links (task ↔ test_case) when task has spec_item_ids.
 */
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const [task] = await db.select().from(tasks).where(eq(tasks.id, id));
  if (!task) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  // 反查 requirement_id（用于 spec_link + test_cases.requirementId）
  const [output] = await db
    .select({requirementId: outputs.requirementId})
    .from(outputs)
    .where(eq(outputs.id, task.outputId))
    .limit(1);

  const requirementId = output?.requirementId ?? null;

  const criteria = Array.isArray(task.acceptanceCriteria)
    ? task.acceptanceCriteria.map((c) => c.text)
    : [];

  const systemMsg = testCasePrompt(
    task.title,
    task.cursorInstruction || "",
    criteria,
  );

  let aiResponse: string;
  try {
    aiResponse = await chat([
      {role: "system", content: systemMsg},
      {role: "user", content: "请生成测试用例。"},
    ]);
  } catch (err) {
    console.error("[test-cases] AI call failed:", err);
    return NextResponse.json(
      {error: "AI service error", detail: String(err)},
      {status: 502},
    );
  }

  let draftCases: DraftTestCase[] = [];
  try {
    const stripped = aiResponse
      .replace(/^```(?:json)?\s*/m, "")
      .replace(/\s*```\s*$/m, "")
      .trim();
    const parsed = JSON.parse(
      stripped.startsWith("{") ? stripped : (stripped.match(/\{[\s\S]*\}/)?.[0] ?? "{}"),
    );
    draftCases = Array.isArray(parsed.testCases) ? parsed.testCases : [];
  } catch {
    return NextResponse.json(
      {error: "failed to parse test cases"},
      {status: 500},
    );
  }

  const normalized = draftCases
    .filter((tc) => tc && (tc.title || tc.expected))
    .map((tc) => ({
      title: tc.title || "未命名用例",
      steps: tc.steps || "",
      expected: tc.expected || "",
      done: false,
    }));

  // 1) 写入 test_cases 表（source='ai_drafted', status='draft'）
  const insertedRows = normalized.length
    ? await db
        .insert(testCasesTable)
        .values(
          normalized.map((tc) => ({
            projectId: task.projectId,
            requirementId,
            taskId: task.id,
            caseNo: buildCaseNo(),
            title: tc.title,
            type: "functional" as const,
            priority: "p2" as const,
            steps: tc.steps
              .split(/\r?\n|；|;/)
              .map((s) => s.trim())
              .filter(Boolean)
              .map((s) => ({action: s})),
            expectedResult: tc.expected || null,
            status: "draft" as const,
            source: "ai_drafted",
          })),
        )
        .returning({id: testCasesTable.id, title: testCasesTable.title})
    : [];

  // 2) 双写：tasks.testCases jsonb（兼容老前端）
  await db
    .update(tasks)
    .set({
      testCases: normalized,
      ...(task.status === "ai_completed" ? {status: "to_test" as const} : {}),
    })
    .where(eq(tasks.id, id));

  // 3) 建立 spec_links（若 task 挂了 spec_item_ids，把每条用例 ↔ spec_item 关联）
  const specItemIds = (task.specItemIds ?? []).filter(Boolean);
  if (specItemIds.length > 0 && insertedRows.length > 0 && requirementId) {
    const linkRows: Array<{
      projectId: string;
      requirementId: string;
      specItemId: string;
      testCaseId: string;
      linkType: "verifies";
      createdBy: string;
    }> = [];
    for (const specItemId of specItemIds) {
      for (const inserted of insertedRows) {
        linkRows.push({
          projectId: task.projectId,
          requirementId,
          specItemId,
          testCaseId: inserted.id,
          linkType: "verifies",
          createdBy: "ai",
        });
      }
    }
    if (linkRows.length > 0) {
      await db.insert(specLinks).values(linkRows);
    }
  }

  return NextResponse.json({
    testCases: normalized,
    insertedIntoTable: insertedRows.length,
  });
}

/**
 * GET /api/tasks/[id]/test-cases
 * Return test cases for the task, preferring test_cases table; fall back to jsonb.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const tableRows = await db
    .select({
      id: testCasesTable.id,
      caseNo: testCasesTable.caseNo,
      title: testCasesTable.title,
      type: testCasesTable.type,
      priority: testCasesTable.priority,
      steps: testCasesTable.steps,
      expectedResult: testCasesTable.expectedResult,
      status: testCasesTable.status,
      source: testCasesTable.source,
      lastRunStatus: testCasesTable.lastRunStatus,
    })
    .from(testCasesTable)
    .where(eq(testCasesTable.taskId, id));

  if (tableRows.length > 0) {
    return NextResponse.json({
      source: "table",
      items: tableRows,
    });
  }

  // Fallback: 老数据，从 tasks.testCases jsonb 读
  const [task] = await db
    .select({testCases: tasks.testCases})
    .from(tasks)
    .where(eq(tasks.id, id))
    .limit(1);

  return NextResponse.json({
    source: "jsonb",
    items: (task?.testCases ?? []).map((tc, i) => ({
      id: `jsonb-${i}`,
      caseNo: `TC-LEGACY-${i + 1}`,
      title: tc.title,
      type: "functional",
      priority: "p2",
      steps: tc.steps
        .split(/\r?\n|；|;/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => ({action: s})),
      expectedResult: tc.expected,
      status: "draft",
      source: "legacy",
    })),
  });
}
