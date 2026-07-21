/**
 * Link tasks to spec_items via keyword overlap.
 * Used after compile to populate tasks.specItemIds so that:
 *   - Machine validation M2 (orphan_task) can pass
 *   - Phase C test-case generator can build spec_links → converge D2 turns green
 *
 * Strategy: tokenize each side with the same stopword filter as machine-validate,
 * compute Jaccard similarity, link when overlap ≥ 2 tokens OR Jaccard ≥ 0.34.
 */

import {db} from "@/lib/db";
import {tasks, specItems, outputs} from "@/lib/db/schema";
import {eq, and, desc} from "drizzle-orm";

const CN_STOPWORDS = new Set([
  "的", "了", "和", "与", "或", "及", "在", "为", "是", "对", "可",
  "能", "应", "该", "需", "要", "并", "以", "按", "将", "由", "从",
  "到", "向", "中", "等", "功能", "支持", "提供", "实现", "进行",
]);

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[\s,，。.;；:：!！?？()（）\[\]【】"'`/\\-]+/)
      .filter((t) => t.length >= 2 && !CN_STOPWORDS.has(t)),
  );
}

function intersectionSize(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const t of a) if (b.has(t)) n++;
  return n;
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const inter = intersectionSize(a, b);
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

export interface SpecItemForLinking {
  id: string;
  code: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
}

export interface TaskForLinking {
  id: string;
  title: string;
}

export interface LinkTasksResult {
  totalTasks: number;
  totalSpecItems: number;
  linkedTasks: number;
  totalLinks: number;
  unmatched: Array<{taskId: string; title: string}>;
}

/**
 * In-memory matching: compute best spec_item for each task.
 * Returns a map taskId → specItemId[].
 */
export function matchTasksToSpecItems(
  taskList: TaskForLinking[],
  specItemList: SpecItemForLinking[],
): Map<string, string[]> {
  const specTokens = new Map<string, Set<string>>();
  for (const si of specItemList) {
    specTokens.set(
      si.id,
      new Set([
        ...tokenize(si.title),
        ...tokenize(si.description),
        ...si.acceptanceCriteria.flatMap((c) => [...tokenize(c)]),
      ]),
    );
  }

  const result = new Map<string, string[]>();

  for (const task of taskList) {
    const taskTokens = tokenize(task.title);
    if (taskTokens.size === 0) {
      result.set(task.id, []);
      continue;
    }

    const scored: Array<{id: string; score: number; overlap: number}> = [];
    for (const [siId, siTok] of specTokens) {
      const overlap = intersectionSize(taskTokens, siTok);
      const sim = jaccard(taskTokens, siTok);
      // 关联门槛：≥2 个共同词 OR Jaccard ≥ 0.34
      if (overlap >= 2 || sim >= 0.34) {
        scored.push({id: siId, score: overlap + sim, overlap});
      }
    }

    scored.sort((a, b) => b.score - a.score);
    // 单个 task 最多关联 3 个 spec_item（避免过度泛化）
    result.set(task.id, scored.slice(0, 3).map((s) => s.id));
  }

  return result;
}

/**
 * Persist task-spec_item matching to tasks.specItemIds.
 * Returns counts for observability.
 */
export async function linkTasksToSpecItems(
  requirementId: string,
): Promise<LinkTasksResult> {
  const specItemList = await db
    .select({
      id: specItems.id,
      code: specItems.code,
      title: specItems.title,
      description: specItems.description,
      acceptanceCriteria: specItems.acceptanceCriteria,
    })
    .from(specItems)
    .where(
      and(
        eq(specItems.requirementId, requirementId),
        eq(specItems.status, "active"),
      ),
    );

  if (specItemList.length === 0) {
    return {
      totalTasks: 0,
      totalSpecItems: 0,
      linkedTasks: 0,
      totalLinks: 0,
      unmatched: [],
    };
  }

  // 找到该需求最新 output 下的 tasks
  const [latestOutput] = await db
    .select({id: outputs.id})
    .from(outputs)
    .where(eq(outputs.requirementId, requirementId))
    .orderBy(desc(outputs.createdAt))
    .limit(1);
  if (!latestOutput) {
    return {
      totalTasks: 0,
      totalSpecItems: specItemList.length,
      linkedTasks: 0,
      totalLinks: 0,
      unmatched: [],
    };
  }

  const taskRows = await db
    .select({id: tasks.id, title: tasks.title})
    .from(tasks)
    .where(eq(tasks.outputId, latestOutput.id));

  const matchMap = matchTasksToSpecItems(taskRows, specItemList);

  let linkedTasks = 0;
  let totalLinks = 0;
  const unmatched: Array<{taskId: string; title: string}> = [];

  for (const t of taskRows) {
    const ids = matchMap.get(t.id) ?? [];
    await db
      .update(tasks)
      .set({specItemIds: ids})
      .where(eq(tasks.id, t.id));
    if (ids.length > 0) {
      linkedTasks++;
      totalLinks += ids.length;
    } else {
      unmatched.push({taskId: t.id, title: t.title});
    }
  }

  return {
    totalTasks: taskRows.length,
    totalSpecItems: specItemList.length,
    linkedTasks,
    totalLinks,
    unmatched,
  };
}
