import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {
  outputs,
  requirements,
  requirementPrototypes,
  tasks as tasksTable,
} from "@/lib/db/schema";
import {eq, desc} from "drizzle-orm";
import {linkTasksToSpecItems} from "@/lib/spec/link-tasks";

// POST /api/requirements/[id]/kanban — generate task cards from compiled instructions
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

  // Fetch latest output with compiled instructions
  const [output] = await db
    .select()
    .from(outputs)
    .where(eq(outputs.requirementId, id))
    .orderBy(desc(outputs.createdAt));

  if (!output || !output.cursorInstructions) {
    return NextResponse.json(
      {error: "no compiled instructions"},
      {status: 400},
    );
  }

  // Prevent duplicate: if tasks already exist for this output, return them
  const existingTasks = await db
    .select()
    .from(tasksTable)
    .where(eq(tasksTable.outputId, output.id));

  if (existingTasks.length > 0) {
    // 即使 task 已存在，也跑一次 link（幂等）——
    // 修复历史数据：之前生成的 task 可能没有 specItemIds
    let linkResult: Awaited<ReturnType<typeof linkTasksToSpecItems>> | null = null;
    try {
      linkResult = await linkTasksToSpecItems(id);
    } catch (err) {
      console.warn("[kanban] re-link failed (non-blocking):", err);
    }
    return NextResponse.json({tasks: existingTasks, alreadyGenerated: true, linkResult});
  }

  // Parse tasks
  let compiledTasks: {
    id: string;
    title: string;
    content: string;
    acceptanceCriteria?: string[];
    agentRole?: string;
    recommendedAssigneeId?: string;
    recommendationReason?: string;
  }[];
  try {
    const parsed = JSON.parse(output.cursorInstructions);
    compiledTasks = parsed.tasks || [];
  } catch {
    return NextResponse.json(
      {error: "failed to parse instructions"},
      {status: 500},
    );
  }

  // 拉需求的关联原型 ID（写入每个 task.metadata，scheduler pending 下发用）
  const linkedProtoRows = await db
    .select({prototypeId: requirementPrototypes.prototypeId})
    .from(requirementPrototypes)
    .where(eq(requirementPrototypes.requirementId, id));
  const prototypeIds = linkedProtoRows.map((r) => r.prototypeId);

  // Create task records in DB
  const insertedTasks = [];
  for (let i = 0; i < compiledTasks.length; i++) {
    const t = compiledTasks[i];
    // Convert acceptanceCriteria string[] → {text, done}[]
    const criteria = Array.isArray(t.acceptanceCriteria)
      ? t.acceptanceCriteria
          .filter((c): c is string => typeof c === "string" && c.trim() !== "")
          .map((text) => ({text: text.trim(), done: false}))
      : [];
    const [row] = await db
      .insert(tasksTable)
      .values({
        outputId: output.id,
        projectId: requirement.projectId,
        title: t.title,
        cursorInstruction: t.content,
        acceptanceCriteria: criteria,
        // Created without assignee — dispatched later via HITL "一键下发".
        // Unassigned pending tasks are NOT pulled by the scheduler.
        status: "pending",
        agentRole: t.agentRole || "fullstack",
        recommendedAssigneeId: t.recommendedAssigneeId || null,
        recommendationReason: t.recommendationReason || null,
        orderIndex: i,
        metadata: prototypeIds.length > 0 ? {prototypeIds} : {},
      })
      .returning();
    insertedTasks.push(row);
  }

  // spec-kit：把 task 自动关联到 spec_items（关键词匹配），
  // 让后续"生成测试用例"能自动建 spec_links → converge D2 才能变绿
  let linkResult: Awaited<ReturnType<typeof linkTasksToSpecItems>> | null = null;
  try {
    linkResult = await linkTasksToSpecItems(id);
  } catch (err) {
    console.warn("[kanban] link tasks to spec_items failed (non-blocking):", err);
  }

  return NextResponse.json({tasks: insertedTasks, linkResult});
}
