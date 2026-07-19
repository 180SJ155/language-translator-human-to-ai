import {NextResponse} from "next/server";
import {db} from "@/lib/db";
import {requirements, projects} from "@/lib/db/schema";
import {eq} from "drizzle-orm";
import {analysisQueue} from "@/lib/queue/analysis-queue";

export const runtime = "nodejs";

// POST /api/requirements/[id]/analyze — 将初次 AI 分析投递到异步队列，立即返回 202
export async function POST(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  // 前置检查：需求与项目必须存在
  const [requirement] = await db
    .select()
    .from(requirements)
    .where(eq(requirements.id, id));

  if (!requirement) {
    return NextResponse.json({error: "not found"}, {status: 404});
  }

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, requirement.projectId));

  if (!project) {
    return NextResponse.json({error: "project not found"}, {status: 404});
  }

  // 标记为分析中，随后把长耗时逻辑交给队列 worker 处理
  await db
    .update(requirements)
    .set({status: "analyzing", updatedAt: new Date()})
    .where(eq(requirements.id, id));

  const job = await analysisQueue.add("analyze", {requirementId: id});

  return NextResponse.json({jobId: job.id}, {status: 202});
}
