import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  outputs,
  requirements,
  projects,
  projectAnalyses,
} from "@/lib/db/schema";
import {eq, desc, and} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {compilePrompt} from "@/lib/ai/prompts";
import type {AnalysisReport} from "@/lib/repo/analyzer";
import {retrieveCodeContext} from "@/lib/repo/code-context";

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

  // Fetch latest done analysis for this project (if any)
  let analysisReportText: string | undefined;
  let repoDir: string | undefined;
  if (project) {
    const [analysis] = await db
      .select()
      .from(projectAnalyses)
      .where(
        and(
          eq(projectAnalyses.projectId, project.id),
          eq(projectAnalyses.status, "done"),
        ),
      )
      .orderBy(desc(projectAnalyses.createdAt))
      .limit(1);

    if (analysis?.report) {
      const r = analysis.report as AnalysisReport;
      analysisReportText = [
        `- 项目：${project.name}`,
        `- 概述：${r.overview}`,
        `- 技术栈：${r.techStack?.map((t) => `${t.name}（${t.role}）`).join(", ")}`,
        `- 核心模块：\n${r.coreModules?.map((m) => `  • ${m.name} (${m.path}): ${m.responsibility}`).join("\n")}`,
        `- 数据流：${r.dataFlow}`,
        `- 目录结构：${r.directoryStructure}`,
      ].join("\n");
      repoDir = analysis.repoDir || undefined;
    }
  }

  // Retrieve code context for grounding (anti-hallucination)
  let existingCodeReferences: string | undefined;
  if (repoDir && output.businessSummary) {
    try {
      const result = await retrieveCodeContext(output.businessSummary, repoDir, {
        maxFiles: 12,
        maxTotalChars: 15_000,
      });
      existingCodeReferences = result.formattedContext || undefined;
    } catch (err) {
      console.warn("[compile] code context retrieval failed:", err);
    }
  }

  // Call AI to compile instructions
  const systemMsg = compilePrompt(output.businessSummary, {
    name: project?.name || "未命名项目",
    techStack: (project?.techStack as string[]) || [],
    fileTree: project?.fileTree || undefined,
    analysisReport: analysisReportText,
    existingCodeReferences,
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
    // Strip markdown code fences if present
    const stripped = aiResponse
      .replace(/^```(?:json)?\s*/m, "")
      .replace(/\s*```\s*$/m, "")
      .trim();
    parsed = JSON.parse(stripped);
  } catch {
    // Try to extract JSON object from anywhere in the string
    try {
      const jsonMatch = aiResponse.match(/\{[\s\S]*\}/);
      parsed = JSON.parse(jsonMatch ? jsonMatch[0] : aiResponse);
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
  }

  // Defensive: if AI returned a single task whose content is itself a JSON tasks list,
  // unwrap it (AI wrapping bug)
  if (parsed.tasks?.length === 1) {
    const onlyTask = parsed.tasks[0];
    const contentStr = onlyTask.content ?? "";
    // Detect nested JSON code block in content
    const nestedJsonMatch =
      contentStr.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/) ||
      contentStr.match(/^(\{[\s\S]*"tasks"\s*:[\s\S]*\})$/m);
    if (nestedJsonMatch) {
      try {
        const inner = JSON.parse(nestedJsonMatch[1]);
        if (Array.isArray(inner.tasks) && inner.tasks.length > 1) {
          parsed = inner;
        }
      } catch {
        // not valid JSON, keep original
      }
    }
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
