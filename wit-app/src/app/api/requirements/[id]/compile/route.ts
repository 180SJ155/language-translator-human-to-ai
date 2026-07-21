import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  outputs,
  requirements,
  projects,
  projectAnalyses,
  userProjects,
  users,
  tasks,
  specItems,
} from "@/lib/db/schema";
import {eq, desc, and, inArray} from "drizzle-orm";
import {chat} from "@/lib/ai/deepseek";
import {
  compilePrompt,
  type TeamMemberProfile,
  type ConsistencyReport,
} from "@/lib/ai/prompts";
import type {AnalysisReport} from "@/lib/repo/analyzer";
import {searchCode} from "@/lib/repo/code-search";
import {extractAndPersistSpecItems} from "@/lib/spec/extract";
import {freezeSnapshot} from "@/lib/spec/snapshot";
import {runConsistencyWithRetry} from "@/lib/spec/run-consistency";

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

  // Retrieve code context for grounding (anti-hallucination) — 语义检索优先，grep 兜底
  let existingCodeReferences: string | undefined;
  if (project && output.businessSummary) {
    try {
      const result = await searchCode(output.businessSummary, {
        projectId: project.id,
        repoDir,
        maxSnippets: 12,
        maxTotalChars: 15_000,
      });
      existingCodeReferences = result.formattedContext || undefined;
    } catch (err) {
      console.warn("[compile] code context retrieval failed:", err);
    }
  }

  // Build team member profiles (skills + current workload) for smart assignment
  let teamMembers: TeamMemberProfile[] = [];
  if (project) {
    const members = await db
      .select({
        id: users.id,
        username: users.username,
        skills: users.skills,
      })
      .from(userProjects)
      .innerJoin(users, eq(users.id, userProjects.userId))
      .where(
        and(
          eq(userProjects.projectId, project.id),
          eq(users.status, "active"),
        ),
      );

    if (members.length > 0) {
      const memberIds = members.map((m) => m.id);
      // Count each member's active (pending / in_progress) tasks as a load signal
      const activeTasks = await db
        .select({assigneeId: tasks.assigneeId, status: tasks.status})
        .from(tasks)
        .where(inArray(tasks.assigneeId, memberIds));

      const loadMap = new Map<string, number>();
      for (const t of activeTasks) {
        if (
          t.assigneeId &&
          (t.status === "pending" || t.status === "in_progress")
        ) {
          loadMap.set(t.assigneeId, (loadMap.get(t.assigneeId) ?? 0) + 1);
        }
      }

      teamMembers = members.map((m) => ({
        id: m.id,
        username: m.username,
        skills: Array.isArray(m.skills) ? m.skills : [],
        activeTaskCount: loadMap.get(m.id) ?? 0,
      }));
    }
  }
  const validMemberIds = new Set(teamMembers.map((m) => m.id));

  // Call AI to compile instructions
  const systemMsg = compilePrompt(output.businessSummary, {
    name: project?.name || "未命名项目",
    techStack: (project?.techStack as string[]) || [],
    fileTree: project?.fileTree || undefined,
    analysisReport: analysisReportText,
    existingCodeReferences,
    teamMembers,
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
      acceptanceCriteria?: string[];
      agentRole?: string;
      recommendedAssigneeId?: string;
      recommendationReason?: string;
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

  // Validate AI's assignment recommendations against real member ids and
  // normalize the agent role. Prevents hallucinated ids from leaking through.
  const VALID_ROLES = new Set([
    "frontend",
    "backend",
    "dba",
    "test",
    "fullstack",
  ]);
  const normalizedTasks = (parsed.tasks ?? []).map((t) => {
    const rec = t.recommendedAssigneeId?.trim();
    const validRec = rec && validMemberIds.has(rec) ? rec : "";
    const role =
      t.agentRole && VALID_ROLES.has(t.agentRole) ? t.agentRole : "fullstack";
    return {
      ...t,
      agentRole: role,
      recommendedAssigneeId: validRec,
      recommendationReason: validRec ? t.recommendationReason ?? "" : "",
    };
  });

  // Update output with compiled instructions
  await db
    .update(outputs)
    .set({
      cursorInstructions: JSON.stringify({tasks: normalizedTasks}),
      confirmedAt: new Date(),
    })
    .where(eq(outputs.id, output.id));

  // Update requirement status
  await db
    .update(requirements)
    .set({status: "compiled", updatedAt: new Date()})
    .where(eq(requirements.id, id));

  // 一致性校验：spec-kit 完整链路（提取 spec_items → 机器校验 + AI 重试 → 冻结 snapshot）
  // 失败不阻断 compile 主流程，前端展示 warn 后由用户决定是否继续
  let consistencyReport: ConsistencyReport | null = null;

  try {
    // 1) 从 BDD summary + clarify 历史提取 spec_items（AI 调用，失败则降级为空列表）
    let extractedCount = 0;
    try {
      const result = await extractAndPersistSpecItems(id, output.businessSummary, []);
      extractedCount = result.inserted;
    } catch (err) {
      console.warn("[compile] spec_items extraction failed (non-blocking):", err);
    }

    // 读回提取结果（可能为空，机器校验和 AI 都能处理空 spec_items）
    const items = await db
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
          eq(specItems.requirementId, id),
          eq(specItems.status, "active"),
        ),
      );

    // 2) 机器校验 + AI 重试链（最多 3 次 attempt）
    const runResult = await runConsistencyWithRetry({
      requirementId: id,
      outputId: output.id,
      businessSummary: output.businessSummary,
      tasks: normalizedTasks.map((t) => ({
        id: t.id,
        title: t.title,
        content: t.content,
        acceptanceCriteria: t.acceptanceCriteria,
      })),
      specItems: items.map((it) => ({
        id: it.id,
        code: it.code,
        title: it.title,
        description: it.description,
        acceptanceCriteria: it.acceptanceCriteria,
      })),
    });

    consistencyReport = runResult.finalReport;

    // 3) 冻结 spec_snapshot（即使 spec_items 为空也冻结，作为基线）
    await freezeSnapshot({
      requirementId: id,
      trigger: "compile",
      bddSummary: output.businessSummary,
      machineReport: runResult.attempts.at(-1)?.machineReport,
      aiReport: consistencyReport,
    }).catch((err) =>
      console.warn("[compile] freeze snapshot failed (non-blocking):", err),
    );
  } catch (err) {
    console.warn("[compile] spec-kit flow failed (non-blocking):", err);
  }

  // 把一致性报告随 cursorInstructions 一起持久化（保持向后兼容）
  if (consistencyReport) {
    await db
      .update(outputs)
      .set({
        cursorInstructions: JSON.stringify({
          tasks: normalizedTasks,
          consistencyReport,
        }),
      })
      .where(eq(outputs.id, output.id));
  }

  return NextResponse.json({tasks: normalizedTasks, consistencyReport});
}
