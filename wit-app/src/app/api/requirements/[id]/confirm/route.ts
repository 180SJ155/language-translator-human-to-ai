import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements, outputs, projects, conversations} from "@/lib/db/schema";
import {eq, asc} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {summaryPrompt} from "@/lib/ai/prompts";
import {indexFromConfirmedRequirement} from "@/lib/knowledge/auto-indexer";

// POST /api/requirements/[id]/confirm — generate business summary
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  // Fetch requirement
  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  // Fetch project
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, requirement.projectId));

  // Build accumulated business logic from conversation
  const history = await db
    .select()
    .from(conversations)
    .where(eq(conversations.requirementId, id))
    .orderBy(asc(conversations.createdAt));

  // Get the latest assistant message with businessLogic
  const lastAiMessage = [...history]
    .reverse()
    .find((m) => m.role === "assistant" && m.metadata);

  const businessLogic =
    (lastAiMessage?.metadata as {businessLogic?: string})?.businessLogic ||
    lastAiMessage?.content ||
    requirement.rawText ||
    "";

  // Call AI to generate summary
  const systemMsg = summaryPrompt(businessLogic, {
    name: project?.name || "未命名项目",
    techStack: (project?.techStack as string[]) || [],
  });

  let aiResponse: string;
  try {
    aiResponse = await chat([
      {role: "system", content: systemMsg},
      {role: "user", content: "请生成业务确认单。"},
    ]);
  } catch (err) {
    console.error("[confirm] AI call failed:", err);
    return NextResponse.json(
      {error: "AI service error", detail: String(err)},
      {status: 502},
    );
  }

  // Parse
  let parsed: {
    businessSummary?: string;
    riskLevel?: string;
    riskDescription?: string;
  };

  try {
    const jsonMatch =
      aiResponse.match(/```json\s*([\s\S]*?)\s*```/) ||
      aiResponse.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[1] || jsonMatch[0] : aiResponse);
  } catch {
    parsed = {
      businessSummary: aiResponse,
      riskLevel: "low",
      riskDescription: "",
    };
  }

  // Save output record
  await db.insert(outputs).values({
    requirementId: id,
    businessSummary: parsed.businessSummary || aiResponse,
    riskHint: JSON.stringify({
      level: parsed.riskLevel || "low",
      description: parsed.riskDescription || "",
    }),
  });

  // Update status
  await db
    .update(requirements)
    .set({status: "confirmed", updatedAt: new Date()})
    .where(eq(requirements.id, id));

  // Async: store confirmed business logic in knowledge base for future reference
  if (project && businessLogic) {
    indexFromConfirmedRequirement(
      project.id,
      id,
      requirement.title,
      businessLogic,
    ).catch((err) =>
      console.warn("[confirm] knowledge indexing failed (non-blocking):", err),
    );
  }

  return NextResponse.json({success: true});
}
