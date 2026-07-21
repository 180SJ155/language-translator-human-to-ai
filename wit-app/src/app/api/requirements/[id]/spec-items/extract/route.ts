import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements, outputs, conversations} from "@/lib/db/schema";
import {eq, asc, desc} from "drizzle-orm";
import {extractAndPersistSpecItems, type ClarifyExchange} from "@/lib/spec/extract";

export const maxDuration = 120;

/**
 * POST /api/requirements/[id]/spec-items/extract
 *
 * Extract structured spec_items from the latest BDD summary + clarify history.
 * Idempotent — re-runs replace active items for the requirement.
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

  const [latestOutput] = await db
    .select({businessSummary: outputs.businessSummary})
    .from(outputs)
    .where(eq(outputs.requirementId, id))
    .orderBy(desc(outputs.createdAt))
    .limit(1);

  const bddSummary =
    latestOutput?.businessSummary || requirement.rawText || "";

  if (!bddSummary.trim()) {
    return NextResponse.json(
      {error: "BDD summary is empty; please confirm the requirement first"},
      {status: 400},
    );
  }

  const history = await db
    .select({
      role: conversations.role,
      content: conversations.content,
    })
    .from(conversations)
    .where(eq(conversations.requirementId, id))
    .orderBy(asc(conversations.createdAt));

  const clarifyHistory: ClarifyExchange[] = [];
  let pendingQuestion: string | null = null;
  for (const msg of history) {
    if (msg.role === "assistant") {
      pendingQuestion = msg.content;
    } else if (msg.role === "user" && pendingQuestion) {
      clarifyHistory.push({question: pendingQuestion, answer: msg.content});
      pendingQuestion = null;
    }
  }

  try {
    const result = await extractAndPersistSpecItems(id, bddSummary, clarifyHistory);
    return NextResponse.json(result);
  } catch (err) {
    console.error("[spec-items/extract] failed:", err);
    return NextResponse.json(
      {error: "extract failed", detail: String(err)},
      {status: 500},
    );
  }
}
