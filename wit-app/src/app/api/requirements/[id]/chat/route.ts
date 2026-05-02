import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements, conversations} from "@/lib/db/schema";
import {eq, asc} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {clarifyPrompt} from "@/lib/ai/prompts";

// POST /api/requirements/[id]/chat — user replies during clarification
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;
  const body = await request.json();
  const {message} = body;

  if (!message || typeof message !== "string") {
    return NextResponse.json({error: "message is required"}, {status: 400});
  }

  // Fetch the requirement
  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  // Save user message
  await db.insert(conversations).values({
    requirementId: id,
    role: "user",
    content: message,
  });

  // Build conversation history for prompt
  const history = await db
    .select()
    .from(conversations)
    .where(eq(conversations.requirementId, id))
    .orderBy(asc(conversations.createdAt));

  const conversationHistory = history
    .filter((m) => m.role !== "system")
    .map((m) => `[${m.role === "assistant" ? "AI" : "用户"}]: ${m.content}`)
    .join("\n\n");

  // Call AI
  const systemPrompt = clarifyPrompt(conversationHistory);
  const aiResponse = await chat([
    {role: "system", content: systemPrompt},
    {role: "user", content: message},
  ]);

  // Parse response
  let parsed: {
    businessLogic?: string;
    hasAmbiguity?: boolean;
    questions?: string[];
    content?: string;
  };

  try {
    const jsonMatch =
      aiResponse.match(/```json\s*([\s\S]*?)\s*```/) ||
      aiResponse.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[1] || jsonMatch[0] : aiResponse);
  } catch {
    parsed = {content: aiResponse, hasAmbiguity: false, questions: []};
  }

  // Save AI response
  await db.insert(conversations).values({
    requirementId: id,
    role: "assistant",
    content: aiResponse,
    metadata: parsed,
  });

  // Update status
  if (!parsed.hasAmbiguity) {
    await db
      .update(requirements)
      .set({status: "confirmed", updatedAt: new Date()})
      .where(eq(requirements.id, id));
  }

  return NextResponse.json({
    businessLogic: parsed.businessLogic,
    hasAmbiguity: parsed.hasAmbiguity ?? false,
    questions: parsed.questions ?? [],
    content: parsed.content,
  });
}
