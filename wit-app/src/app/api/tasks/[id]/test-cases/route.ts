import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {tasks} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {testCasePrompt} from "@/lib/ai/prompts";

export const maxDuration = 120;

interface TestCase {
  title: string;
  steps: string;
  expected: string;
  done?: boolean;
}

/**
 * POST /api/tasks/[id]/test-cases
 * Generate test cases from a task's acceptance criteria via AI, persist them,
 * and move the task into the "to_test" column.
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

  let testCases: TestCase[] = [];
  try {
    const stripped = aiResponse
      .replace(/^```(?:json)?\s*/m, "")
      .replace(/\s*```\s*$/m, "")
      .trim();
    const parsed = JSON.parse(
      stripped.startsWith("{") ? stripped : (stripped.match(/\{[\s\S]*\}/)?.[0] ?? "{}"),
    );
    testCases = Array.isArray(parsed.testCases) ? parsed.testCases : [];
  } catch {
    return NextResponse.json(
      {error: "failed to parse test cases"},
      {status: 500},
    );
  }

  const normalized = testCases
    .filter((tc) => tc && (tc.title || tc.expected))
    .map((tc) => ({
      title: tc.title || "未命名用例",
      steps: tc.steps || "",
      expected: tc.expected || "",
      done: false,
    }));

  await db
    .update(tasks)
    .set({
      testCases: normalized,
      // Only advance to "to_test" from AI-completed; don't regress finished tasks
      ...(task.status === "ai_completed" ? {status: "to_test" as const} : {}),
    })
    .where(eq(tasks.id, id));

  return NextResponse.json({testCases: normalized});
}
