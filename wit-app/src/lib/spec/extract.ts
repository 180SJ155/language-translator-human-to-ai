/**
 * SpecItem extraction: call AI with extractSpecItemsPrompt, parse JSON,
 * persist to spec_items table. Used by the compile flow before freezing snapshot.
 */

import {db} from "@/lib/db";
import {specItems} from "@/lib/db/schema";
import {eq, and} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {extractSpecItemsPrompt, type ExtractedSpecItem} from "@/lib/ai/prompts";

export interface ClarifyExchange {
  question: string;
  answer: string;
}

export interface ExtractSpecItemsResult {
  extracted: number;
  inserted: number;
  skipped: number;
  items: ExtractedSpecItem[];
}

/**
 * Call AI to extract spec items from BDD summary + clarify history.
 * Throws on AI failure or malformed JSON.
 */
export async function callAIForSpecItems(
  bddSummary: string,
  clarifyHistory: ClarifyExchange[],
): Promise<ExtractedSpecItem[]> {
  const systemPrompt = extractSpecItemsPrompt(bddSummary, clarifyHistory);

  const aiResponse = await chat([
    {role: "system", content: systemPrompt},
    {role: "user", content: "请提取 spec items。"},
  ]);

  const stripped = aiResponse
    .replace(/^```(?:json)?\s*/m, "")
    .replace(/\s*```\s*$/m, "")
    .trim();

  const jsonText = stripped.startsWith("{")
    ? stripped
    : (stripped.match(/\{[\s\S]*\}/)?.[0] ?? "{}");

  const parsed = JSON.parse(jsonText) as {specItems?: ExtractedSpecItem[]};
  const items = Array.isArray(parsed.specItems) ? parsed.specItems : [];

  return items
    .filter((it) => it && it.title && it.code)
    .map((it) => ({
      kind: (["functional", "non_functional", "constraint", "scenario"].includes(
        it.kind,
      )
        ? it.kind
        : "functional") as ExtractedSpecItem["kind"],
      code: it.code,
      title: it.title,
      description: it.description ?? "",
      acceptanceCriteria: Array.isArray(it.acceptanceCriteria)
        ? it.acceptanceCriteria.filter((c) => typeof c === "string" && c.trim())
        : [],
      source: (["user", "clarify", "inferred"].includes(it.source)
        ? it.source
        : "inferred") as ExtractedSpecItem["source"],
      sourceRef: it.sourceRef,
    }));
}

/**
 * Persist extracted spec items to the spec_items table for a requirement.
 * Idempotent: re-runs replace all existing items with status='active' for the requirement.
 * Returns count of inserted rows.
 */
export async function persistSpecItems(
  requirementId: string,
  items: ExtractedSpecItem[],
): Promise<number> {
  if (items.length === 0) return 0;

  await db
    .update(specItems)
    .set({status: "dropped"})
    .where(
      and(
        eq(specItems.requirementId, requirementId),
        eq(specItems.status, "active"),
      ),
    );

  const rows = items.map((item) => ({
    requirementId,
    kind: item.kind,
    code: item.code,
    title: item.title,
    description: item.description,
    acceptanceCriteria: item.acceptanceCriteria,
    source: item.source,
    sourceRef: item.sourceRef ?? null,
    status: "active" as const,
  }));

  const inserted = await db.insert(specItems).values(rows).returning({id: specItems.id});
  return inserted.length;
}

/**
 * Full pipeline: call AI + persist. Safe to call from API route or compile flow.
 */
export async function extractAndPersistSpecItems(
  requirementId: string,
  bddSummary: string,
  clarifyHistory: ClarifyExchange[],
): Promise<ExtractSpecItemsResult> {
  const items = await callAIForSpecItems(bddSummary, clarifyHistory);
  const inserted = await persistSpecItems(requirementId, items);

  return {
    extracted: items.length,
    inserted,
    skipped: items.length - inserted,
    items,
  };
}
