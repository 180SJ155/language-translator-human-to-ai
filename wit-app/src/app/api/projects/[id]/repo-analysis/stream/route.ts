import { db } from "@/lib/db";
import { projectAnalyses, projects } from "@/lib/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { getRemoteCommitSha, cloneOrUpdate } from "@/lib/repo/cloner";
import { indexRepo } from "@/lib/repo/indexer";
import { analyzeRepo } from "@/lib/repo/analyzer";

export const maxDuration = 300; // 5 minutes — analysis can take a while

// GET /api/projects/[id]/repo-analysis/stream?repoUrl=<url>&force=true
// Returns a Server-Sent Events stream with analysis progress and final report.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const url = new URL(request.url);
  const repoUrl = url.searchParams.get("repoUrl")?.trim();
  const force = url.searchParams.get("force") === "true";

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      function send(event: string, data: object) {
        controller.enqueue(
          encoder.encode(
            `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
          ),
        );
      }

      try {
        // Validate
        if (!repoUrl) {
          send("error", { message: "缺少 repoUrl 参数" });
          controller.close();
          return;
        }

        // Validate project exists
        const [project] = await db
          .select()
          .from(projects)
          .where(eq(projects.id, id));
        if (!project) {
          send("error", { message: "项目不存在" });
          controller.close();
          return;
        }

        // ── 1. Check cache ─────────────────────────────
        send("progress", { step: "checking", message: "检查分析缓存..." });

        let remoteSha: string | null = null;
        if (!force) {
          remoteSha = await getRemoteCommitSha(repoUrl);
          if (remoteSha) {
            const [cached] = await db
              .select()
              .from(projectAnalyses)
              .where(
                and(
                  eq(projectAnalyses.projectId, id),
                  eq(projectAnalyses.commitSha, remoteSha),
                  eq(projectAnalyses.status, "done"),
                ),
              )
              .limit(1);

            if (cached) {
              send("done", { report: cached.report, cached: true });
              controller.close();
              return;
            }
          }
        }

        // ── 2. Create analysis record ──────────────────
        const [analysis] = await db
          .insert(projectAnalyses)
          .values({
            projectId: id,
            repoUrl,
            commitSha: remoteSha ?? "pending",
            status: "analyzing",
            isForced: force,
          })
          .returning();

        // ── 3. Clone / pull ────────────────────────────
        send("progress", { step: "cloning", message: "正在克隆仓库..." });

        let repoDir: string;
        let commitSha: string;
        try {
          const result = await cloneOrUpdate(repoUrl);
          repoDir = result.repoDir;
          commitSha = result.commitSha;
        } catch (err) {
          await db
            .update(projectAnalyses)
            .set({
              status: "error",
              errorMessage: String(err),
              updatedAt: new Date(),
            })
            .where(eq(projectAnalyses.id, analysis.id));
          send("error", { message: `克隆失败：${String(err)}` });
          controller.close();
          return;
        }

        // ── 4. Index ───────────────────────────────────
        send("progress", { step: "indexing", message: "扫描目录结构..." });
        const index = await indexRepo(repoDir);
        send("progress", {
          step: "indexing",
          message: `发现 ${index.fileList.length} 个文件`,
        });

        // ── 5. AI analysis ─────────────────────────────
        send("progress", {
          step: "analyzing",
          message: `AI 正在阅读源码（${index.fileList.length} 个文件）...`,
        });

        let report;
        try {
          report = await analyzeRepo(repoUrl, index, (step) => {
            send("progress", {
              step,
              message:
                step === "reading_files"
                  ? "正在读取关键文件..."
                  : "DeepSeek 分析中，请耐心等待...",
            });
          });
        } catch (err) {
          await db
            .update(projectAnalyses)
            .set({
              status: "error",
              errorMessage: String(err),
              updatedAt: new Date(),
            })
            .where(eq(projectAnalyses.id, analysis.id));
          send("error", { message: `AI 分析失败：${String(err)}` });
          controller.close();
          return;
        }

        // ── 6. Save & update project ───────────────────
        send("progress", { step: "saving", message: "正在保存分析结果..." });

        await db
          .update(projectAnalyses)
          .set({
            repoDir,
            report,
            commitSha,
            status: "done",
            updatedAt: new Date(),
          })
          .where(eq(projectAnalyses.id, analysis.id));

        // Sync project fields with analysis result
        const techStack = report.techStack.map((t) => t.name);
        const fileTree = index.fileList.slice(0, 150).join("\n");
        await db
          .update(projects)
          .set({ techStack, fileTree, updatedAt: new Date() })
          .where(eq(projects.id, id));

        // Delete other old analyses for this project (keep only latest)
        const older = await db
          .select({ id: projectAnalyses.id })
          .from(projectAnalyses)
          .where(
            and(
              eq(projectAnalyses.projectId, id),
              eq(projectAnalyses.status, "done"),
            ),
          )
          .orderBy(desc(projectAnalyses.createdAt));

        const toDelete = older.slice(1).map((r) => r.id);
        if (toDelete.length > 0) {
          for (const oldId of toDelete) {
            await db
              .delete(projectAnalyses)
              .where(eq(projectAnalyses.id, oldId));
          }
        }

        send("done", { report, analysisId: analysis.id, cached: false });
      } catch (err) {
        console.error("[repo-analysis/stream]", err);
        try {
          controller.enqueue(
            encoder.encode(
              `event: error\ndata: ${JSON.stringify({ message: String(err) })}\n\n`,
            ),
          );
        } catch {
          // controller may already be closed
        }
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
