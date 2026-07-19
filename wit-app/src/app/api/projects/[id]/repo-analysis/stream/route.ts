import {db} from "@/lib/db";
import {projectAnalyses, projects} from "@/lib/db/schema";
import {eq, and, desc} from "drizzle-orm";
import {
  getRemoteCommitSha,
  cloneOrUpdate,
  type RepoCredentials,
} from "@/lib/repo/cloner";
import {indexRepo} from "@/lib/repo/indexer";
import {indexRepoCode} from "@/lib/repo/code-index";
import {
  analyzeRepo,
  analyzeRepoPhased,
  PHASED_THRESHOLD,
} from "@/lib/repo/analyzer";
import {encryptToken, decryptToken} from "@/lib/crypto";

export const maxDuration = 300; // 5 minutes — analysis can take a while

// POST /api/projects/[id]/repo-analysis/stream
// Body: { repoUrl, username?, password?, force? }
//
// Credential resolution order:
//   1. If username + password provided in body → use them AND save encrypted to project
//   2. Else if project has stored credentials → decrypt and use
//   3. Else → proceed without auth (GitHub public repos)
//
// Cache strategy:
//   GitHub repos  → pre-fetch remote SHA via API, skip clone if SHA matches DB
//   Other repos   → always pull first, then compare local SHA to DB
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
) {
  const {id} = await params;

  let body: {
    repoUrl?: string;
    username?: string;
    password?: string;
    branch?: string;
    force?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return new Response(
      `event: error\ndata: ${JSON.stringify({message: "请求格式错误"})}\n\n`,
      {status: 400, headers: {"Content-Type": "text/event-stream"}},
    );
  }

  const repoUrl = body.repoUrl?.trim();
  const force = body.force === true;
  const bodyUsername = body.username?.trim();
  const bodyPassword = body.password?.trim();
  const bodyBranch = body.branch?.trim() || undefined;

  if (
    !repoUrl ||
    (!repoUrl.startsWith("https://") && !repoUrl.startsWith("http://"))
  ) {
    return new Response(
      `event: error\ndata: ${JSON.stringify({message: "repoUrl 必须以 http:// 或 https:// 开头"})}\n\n`,
      {status: 400, headers: {"Content-Type": "text/event-stream"}},
    );
  }
  if (bodyUsername && !bodyPassword) {
    return new Response(
      `event: error\ndata: ${JSON.stringify({message: "提供了用户名但缺少密码/Token"})}\n\n`,
      {status: 400, headers: {"Content-Type": "text/event-stream"}},
    );
  }
  if (bodyPassword && !bodyUsername) {
    return new Response(
      `event: error\ndata: ${JSON.stringify({message: "提供了密码/Token 但缺少用户名"})}\n\n`,
      {status: 400, headers: {"Content-Type": "text/event-stream"}},
    );
  }
  if ((bodyUsername?.length ?? 0) > 255 || (bodyPassword?.length ?? 0) > 512) {
    return new Response(
      `event: error\ndata: ${JSON.stringify({message: "凭证长度超出限制"})}\n\n`,
      {status: 400, headers: {"Content-Type": "text/event-stream"}},
    );
  }
  if ((bodyBranch?.length ?? 0) > 255) {
    return new Response(
      `event: error\ndata: ${JSON.stringify({message: "分支名称长度超出限制"})}\n\n`,
      {status: 400, headers: {"Content-Type": "text/event-stream"}},
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      function send(event: string, data: object) {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      }

      try {
        // Validate project exists
        const [project] = await db
          .select()
          .from(projects)
          .where(eq(projects.id, id));
        if (!project) {
          send("error", {message: "项目不存在"});
          controller.close();
          return;
        }

        // ── Resolve credentials ────────────────────────
        let credentials: RepoCredentials | undefined;

        if (bodyUsername && bodyPassword) {
          // New credentials: save encrypted to project, then use
          credentials = {username: bodyUsername, password: bodyPassword};
          try {
            await db
              .update(projects)
              .set({
                repoUrl,
                repoBranch: bodyBranch ?? null,
                repoUsername: bodyUsername,
                repoTokenEncrypted: encryptToken(bodyPassword),
                updatedAt: new Date(),
              })
              .where(eq(projects.id, id));
          } catch {
            console.error("[repo-analysis/stream] failed to save credentials");
          }
        } else if (project.repoUsername && project.repoTokenEncrypted) {
          // Use stored credentials
          try {
            const password = decryptToken(project.repoTokenEncrypted);
            credentials = {username: project.repoUsername, password};
          } catch {
            send("error", {
              message: "凭证解密失败，请重新输入用户名和 Token",
            });
            controller.close();
            return;
          }
        }

        // Save branch whenever it changes (even without credential update)
        if (
          bodyBranch !== undefined &&
          bodyBranch !== (project.repoBranch ?? undefined)
        ) {
          try {
            await db
              .update(projects)
              .set({
                repoBranch: bodyBranch || null,
                repoUrl,
                updatedAt: new Date(),
              })
              .where(eq(projects.id, id));
          } catch {
            console.error("[repo-analysis/stream] failed to save branch");
          }
        }

        // Resolve effective branch: body > stored project
        const branch = bodyBranch || project.repoBranch || undefined;

        const isGitHub = repoUrl.includes("github.com");

        // ── 1. Check cache ─────────────────────────────
        send("progress", {step: "checking", message: "检查分析缓存..."});

        // GitHub: pre-fetch remote SHA without cloning
        if (!force && isGitHub) {
          const remoteSha = await getRemoteCommitSha(repoUrl, branch);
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
              send("done", {report: cached.report, cached: true});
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
            commitSha: "pending",
            status: "analyzing",
            isForced: force,
          })
          .returning();

        // ── 3. Clone / pull ────────────────────────────
        send("progress", {
          step: "cloning",
          message: isGitHub ? "正在克隆仓库..." : "正在同步仓库（git pull）...",
        });

        let repoDir: string;
        let commitSha: string;
        try {
          const result = await cloneOrUpdate(repoUrl, credentials, branch);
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
          const msg = String(err);
          const isAuthErr =
            msg.includes("Authentication failed") ||
            msg.includes("403") ||
            msg.includes("401") ||
            msg.includes("repository not found");
          send("error", {
            message: isAuthErr
              ? "认证失败：请检查用户名和 Token 是否正确"
              : `克隆失败：${msg}`,
          });
          controller.close();
          return;
        }

        // Non-GitHub: check cache AFTER pull (need real commit SHA)
        if (!force && !isGitHub) {
          const [cached] = await db
            .select()
            .from(projectAnalyses)
            .where(
              and(
                eq(projectAnalyses.projectId, id),
                eq(projectAnalyses.commitSha, commitSha),
                eq(projectAnalyses.status, "done"),
              ),
            )
            .limit(1);

          if (cached) {
            await db
              .delete(projectAnalyses)
              .where(eq(projectAnalyses.id, analysis.id));
            send("done", {report: cached.report, cached: true});
            controller.close();
            return;
          }
        }

        // Update analysis record with real SHA
        await db
          .update(projectAnalyses)
          .set({commitSha, updatedAt: new Date()})
          .where(eq(projectAnalyses.id, analysis.id));

        // ── 4. Index ───────────────────────────────────
        send("progress", {step: "indexing", message: "扫描目录结构..."});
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

        const usePhasedAnalysis =
          index.keyFileContents.length > PHASED_THRESHOLD;

        let report;
        try {
          if (usePhasedAnalysis) {
            report = await analyzeRepoPhased(repoUrl, index, (step, meta) => {
              const phaseMessages: Record<string, string> = {
                phase1_start: "阶段 1/3：分析项目结构...",
                phase2_chunk: `阶段 2/3：分析核心模块（批次 ${meta?.chunkIndex ?? "?"}/${meta?.totalChunks ?? "?"}）...`,
                phase3_start: "阶段 3/3：综合分析，生成报告...",
                phase_done: "AI 分析完成",
              };
              send("progress", {
                step,
                message: phaseMessages[step] ?? step,
                ...meta,
              });
            });
          } else {
            report = await analyzeRepo(repoUrl, index, (step) => {
              send("progress", {
                step,
                message:
                  step === "reading_files"
                    ? "正在读取关键文件..."
                    : "DeepSeek 分析中，请耐心等待...",
              });
            });
          }
        } catch (err) {
          await db
            .update(projectAnalyses)
            .set({
              status: "error",
              errorMessage: String(err),
              updatedAt: new Date(),
            })
            .where(eq(projectAnalyses.id, analysis.id));
          send("error", {message: `AI 分析失败：${String(err)}`});
          controller.close();
          return;
        }

        // ── 6. Save & update project ───────────────────
        send("progress", {step: "saving", message: "正在保存分析结果..."});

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

        const techStack = report.techStack.map((t: {name: string}) => t.name);
        const fileTree = index.fileList.slice(0, 150).join("\n");
        await db
          .update(projects)
          .set({techStack, fileTree, updatedAt: new Date()})
          .where(eq(projects.id, id));

        const older = await db
          .select({id: projectAnalyses.id})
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

        // ── 7. 源码语义索引（供代码问答/需求分析检索，失败不影响分析结果）──
        try {
          send("progress", {
            step: "indexing_code",
            message: "构建源码语义索引（向量化）...",
          });
          const codeResult = await indexRepoCode(
            id,
            analysis.id,
            repoDir,
            (p) => send("progress", {step: "indexing_code", message: p.message}),
          );
          send("progress", {
            step: "indexing_code",
            message: codeResult.skipped
              ? "源码语义索引已跳过"
              : `源码语义索引完成：${codeResult.chunkCount} 个代码块`,
          });
        } catch (err) {
          console.error("[repo-analysis/stream] code index failed:", err);
          send("progress", {
            step: "indexing_code",
            message: "源码语义索引失败（不影响分析结果）",
          });
        }

        send("done", {report, analysisId: analysis.id, cached: false});
      } catch (err) {
        console.error("[repo-analysis/stream]", err);
        try {
          controller.enqueue(
            encoder.encode(
              `event: error\ndata: ${JSON.stringify({message: String(err)})}\n\n`,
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
