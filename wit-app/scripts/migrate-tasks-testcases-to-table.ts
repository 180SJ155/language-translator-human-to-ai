/**
 * 老数据回填：tasks.test_cases jsonb → test_cases 表
 *
 *   cd wit-app && pnpm exec tsx scripts/migrate-tasks-testcases-to-table.ts
 *
 * 背景：tasks.test_cases（jsonb 数组）是早期在 task 行里内联的测试用例，
 * 后续 spec-kit 改造把测试用例抽到了独立的 test_cases 表（带 caseNo、
 * 跑测结果、关联 spec 等）。本脚本把老数据搬到新表，让 tasks/[id] 页面
 * 的"完全切到表"模式能正常显示历史用例。
 *
 * - 幂等：同 task_id 在 test_cases 已有行就跳过，可重复执行
 * - 字段映射：title→title, steps(string)→steps[{action}], expected→expectedResult
 *   done=true→status='active', done=false→status='draft'
 * - source='legacy' 方便后续区分
 * - caseNo 走 insertWithGeneratedNo('case')，复用 TC-XXXX 自增规则
 */
import {config} from "dotenv";
import {resolve} from "node:path";

config({path: resolve(process.cwd(), ".env.local"), override: true});

/* eslint-disable @typescript-eslint/no-explicit-any */
let db: any;
let testCases: any, tasks: any, outputs: any;
let eq: any, ne: any, isNull: any;
let insertWithGeneratedNo: any;
/* eslint-enable @typescript-eslint/no-explicit-any */

interface LegacyTestCase {
  title: string;
  steps: string;
  expected: string;
  done?: boolean;
}

async function main() {
  const schema = await import("@/lib/db/schema");
  const orm = await import("drizzle-orm");
  const numbering = await import("@/lib/testing/numbering");
  const dbModule = await import("@/lib/db");

  db = dbModule.db;
  testCases = schema.testCases;
  tasks = schema.tasks;
  outputs = schema.outputs;
  eq = orm.eq;
  ne = orm.ne;
  isNull = orm.isNull;
  insertWithGeneratedNo = numbering.insertWithGeneratedNo;

  const allTasks = await db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      outputId: tasks.outputId,
      testCases: tasks.testCases,
    })
    .from(tasks)
    .where(ne(tasks.testCases, []));

  console.log(`[migrate] 扫描到 ${allTasks.length} 个含 legacy test_cases 的 task`);

  let skipped = 0;
  let migratedTasks = 0;
  let migratedCases = 0;
  const outputCache = new Map<string, string | null>();

  for (const t of allTasks) {
    const legacy = (t.testCases ?? []) as LegacyTestCase[];
    if (legacy.length === 0) {
      skipped++;
      continue;
    }

    // 幂等：已有行就跳过
    const existing = await db
      .select({id: testCases.id})
      .from(testCases)
      .where(eq(testCases.taskId, t.id))
      .limit(1);
    if (existing.length > 0) {
      skipped++;
      continue;
    }

    let requirementId: string | null = null;
    if (t.outputId) {
      if (!outputCache.has(t.outputId)) {
        const [out] = await db
          .select({requirementId: outputs.requirementId})
          .from(outputs)
          .where(eq(outputs.id, t.outputId))
          .limit(1);
        outputCache.set(t.outputId, out?.requirementId ?? null);
      }
      requirementId = outputCache.get(t.outputId) ?? null;
    }

    let taskInserted = 0;
    for (const item of legacy) {
      if (!item || typeof item.title !== "string" || !item.title.trim()) continue;
      await insertWithGeneratedNo("case", (caseNo: string) =>
        db.insert(testCases).values({
          projectId: t.projectId,
          requirementId,
          taskId: t.id,
          caseNo,
          title: item.title,
          type: "functional",
          priority: "p2",
          steps: [
            {
              action: item.steps ?? "",
              ...(item.expected ? {expected: item.expected} : {}),
            },
          ],
          expectedResult: item.expected ?? null,
          status: item.done ? "active" : "draft",
          source: "legacy",
        }).returning(),
      );
      taskInserted++;
      migratedCases++;
    }

    if (taskInserted > 0) migratedTasks++;
  }

  console.log(
    `[migrate] 完成：迁移 task ${migratedTasks} 个 / 用例 ${migratedCases} 条 / 跳过 ${skipped} 个 task`,
  );
  process.exit(0);
}

main().catch((err) => {
  console.error("[migrate] 失败：", err);
  process.exit(1);
});
