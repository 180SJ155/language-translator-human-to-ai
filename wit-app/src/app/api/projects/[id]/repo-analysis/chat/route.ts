import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { projectAnalyses } from "@/lib/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { runAgent } from "@/lib/repo/agent";
import type { AnalysisReport } from "@/lib/repo/analyzer";

export const maxDuration = 120;

// POST /api/projects/[id]/repo-analysis/chat
// Body: { question: string, history: Array<{role, content}> }
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let body: {
    question?: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }

  const question = body.question?.trim();
  if (!question) {
    return NextResponse.json({ error: "question is required" }, { status: 400 });
  }

  // Fetch latest done analysis
  const [analysis] = await db
    .select()
    .from(projectAnalyses)
    .where(
      and(
        eq(projectAnalyses.projectId, id),
        eq(projectAnalyses.status, "done"),
      ),
    )
    .orderBy(desc(projectAnalyses.createdAt))
    .limit(1);

  if (!analysis) {
    return NextResponse.json(
      { error: "尚未完成仓库分析，请先触发分析" },
      { status: 400 },
    );
  }

  if (!analysis.repoDir) {
    return NextResponse.json(
      { error: "分析目录不存在，请重新分析" },
      { status: 400 },
    );
  }

  const report = analysis.report as AnalysisReport;
  const history = body.history ?? [];

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      function send(data: object) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(data)}\n\n`),
        );
      }

      try {
        const generator = runAgent(
          question,
          analysis.repoDir!,
          report,
          history,
          id,
        );

        for await (const event of generator) {
          send(event);
        }
      } catch (err) {
        send({ type: "error", message: String(err) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
