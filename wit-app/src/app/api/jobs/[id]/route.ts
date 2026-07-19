import {NextResponse} from "next/server";
import {Job} from "bullmq";
import {analysisQueue} from "@/lib/queue/analysis-queue";

export const runtime = "nodejs";

// GET /api/jobs/[id] — 查询 bullmq 任务状态供前端轮询
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  const job = await Job.fromId(analysisQueue, id);

  if (!job) {
    return NextResponse.json({error: "job not found"}, {status: 404});
  }

  const state = await job.getState();

  return NextResponse.json({
    id: job.id,
    name: job.name,
    state,
    progress: job.progress,
    returnvalue: job.returnvalue ?? null,
    failedReason: job.failedReason ?? null,
    attemptsMade: job.attemptsMade,
    finishedOn: job.finishedOn ?? null,
    processedOn: job.processedOn ?? null,
  });
}
