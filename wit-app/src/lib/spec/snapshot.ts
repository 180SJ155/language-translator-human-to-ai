/**
 * Spec snapshot: freeze a versioned copy of spec_items + tasks_summary at compile time.
 * Used by converge (Phase E) to detect drift between spec and actual implementation.
 */

import {db} from "@/lib/db";
import {specItems, specSnapshots, tasks, outputs} from "@/lib/db/schema";
import {eq, desc, and} from "drizzle-orm";

export interface SnapshotInput {
  requirementId: string;
  trigger: "compile" | "manual" | "converge";
  bddSummary?: string;
  machineReport?: unknown;
  aiReport?: unknown;
}

export interface FrozenSnapshot {
  id: string;
  version: number;
  itemCount: number;
  taskCount: number;
}

/**
 * Freeze a snapshot. Auto-increments version by looking up the latest existing version
 * for the same requirement.
 */
export async function freezeSnapshot(
  input: SnapshotInput,
): Promise<FrozenSnapshot> {
  const [latest] = await db
    .select({version: specSnapshots.version})
    .from(specSnapshots)
    .where(eq(specSnapshots.requirementId, input.requirementId))
    .orderBy(desc(specSnapshots.version))
    .limit(1);

  const nextVersion = (latest?.version ?? 0) + 1;

  const items = await db
    .select({
      id: specItems.id,
      kind: specItems.kind,
      code: specItems.code,
      title: specItems.title,
      description: specItems.description,
      acceptanceCriteria: specItems.acceptanceCriteria,
      source: specItems.source,
      sourceRef: specItems.sourceRef,
      status: specItems.status,
    })
    .from(specItems)
    .where(
      and(
        eq(specItems.requirementId, input.requirementId),
        eq(specItems.status, "active"),
      ),
    );

  // 查找该需求最新一份 output 下的 tasks（snapshot 只冻结"当前"任务集合）
  const [latestOutput] = await db
    .select({id: outputs.id})
    .from(outputs)
    .where(eq(outputs.requirementId, input.requirementId))
    .orderBy(desc(outputs.createdAt))
    .limit(1);

  const taskRows = latestOutput
    ? await db
        .select({
          id: tasks.id,
          title: tasks.title,
          acceptanceCriteria: tasks.acceptanceCriteria,
          specItemIds: tasks.specItemIds,
        })
        .from(tasks)
        .where(eq(tasks.outputId, latestOutput.id))
    : [];

  const tasksSummary = taskRows.map((t) => ({
    id: t.id,
    title: t.title,
    acceptanceCriteria: t.acceptanceCriteria,
    specItemIds: t.specItemIds,
  }));

  const [inserted] = await db
    .insert(specSnapshots)
    .values({
      requirementId: input.requirementId,
      version: nextVersion,
      trigger: input.trigger,
      specItems: items,
      tasksSummary,
      bddSummary: input.bddSummary,
      machineReport: input.machineReport as never,
      aiReport: input.aiReport as never,
    })
    .returning({id: specSnapshots.id, version: specSnapshots.version});

  return {
    id: inserted.id,
    version: inserted.version,
    itemCount: items.length,
    taskCount: tasksSummary.length,
  };
}
