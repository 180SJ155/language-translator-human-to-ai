import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {outputs, requirements, projects} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {compilePrompt} from "@/lib/ai/prompts";

// Allow up to 5 minutes for AI compilation
export const maxDuration = 300;

// POST /api/requirements/[id]/compile — compile instructions from confirmed business summary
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

  // Fetch latest output (must have business summary)
  const [output] = await db
    .select()
    .from(outputs)
    .where(eq(outputs.requirementId, id))
    .orderBy(desc(outputs.createdAt));

  if (!output || !output.businessSummary) {
    return NextResponse.json(
      {error: "no business summary to compile"},
      {status: 400},
    );
  }

  // Call AI to compile instructions
  const systemMsg = compilePrompt(output.businessSummary, {
    name: project?.name || "未命名项目",
    techStack: (project?.techStack as string[]) || [],
    fileTree: project?.fileTree || undefined,
  });

  let aiResponse: string;
  try {
    aiResponse = await chat([
      {role: "system", content: systemMsg},
      {role: "user", content: "请编译开发指令。"},
    ]);
  } catch (err) {
    console.error("[compile] AI call failed:", err);
    return NextResponse.json(
      {error: "AI service error", detail: String(err)},
      {status: 502},
    );
  }

  // Parse
  let parsed: {
    tasks?: {
      id: string;
      title: string;
      tag?: string;
      tagColor?: string;
      content: string;
    }[];
  };

  try {
    const jsonMatch =
      aiResponse.match(/```json\s*([\s\S]*?)\s*```/) ||
      aiResponse.match(/\{[\s\S]*\}/);
    parsed = JSON.parse(jsonMatch ? jsonMatch[1] || jsonMatch[0] : aiResponse);
  } catch {
    parsed = {
      tasks: [
        {
          id: "task-1",
          title: "Task 1: 完整开发指令",
          content: aiResponse,
        },
      ],
    };
  }

  // Update output with compiled instructions
  await db
    .update(outputs)
    .set({
      cursorInstructions: JSON.stringify({tasks: parsed.tasks}),
      confirmedAt: new Date(),
    })
    .where(eq(outputs.id, output.id));

  // Update requirement status
  await db
    .update(requirements)
    .set({status: "compiled", updatedAt: new Date()})
    .where(eq(requirements.id, id));

  return NextResponse.json({tasks: parsed.tasks});
}
