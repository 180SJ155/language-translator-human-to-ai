import { spawn } from "child_process";
import readline from "readline";
import { jsonrepair } from "jsonrepair";
import { config } from "./config.js";
import * as gitManager from "./git-manager.js";
import * as notifier from "./notifier.js";
import * as db from "./db.js";
import type { WitTask, ExecutionPlan, ReviewReport } from "./types.js";

export interface ExecutionResult {
  title: string;
  branch: string;
  status: "done" | "failed";
  grade?: string;
  summary?: string;
  error?: string;
}

export async function executeTask(task: WitTask): Promise<ExecutionResult> {
  const projectName = task.project?.name;
  if (!projectName) {
    throw new Error(`任务 ${task.id} 没有关联项目`);
  }

  const targetDir = gitManager.resolveProjectDir(projectName, task.project?.repoUrl);
  const branchName = `${config.git.branchPrefix}task-${task.id.slice(0, 8)}`;

  console.log(`\n${"=".repeat(60)}`);
  console.log(`[orchestrator] 开始执行任务: ${task.title}`);
  console.log(`[orchestrator] 目标目录: ${targetDir}`);
  console.log(`[orchestrator] 分支: ${branchName}`);
  console.log(`${"=".repeat(60)}\n`);

  const job = await db.createJob(task.id, branchName);
  let phase = "init";
  let currentAgent = "";

  // Mark task as in_progress — we're about to start executing
  await db.setTaskInProgress(task.id);

  try {
    // Step 0: 确保项目仓库存在
    phase = "repo-setup";
    await gitManager.ensureRepo(targetDir, task.project?.repoUrl);

    // Step 1: 建分支
    phase = "branch-setup";
    await gitManager.checkoutNewBranch(targetDir, branchName);

    // Step 2: Planner
    phase = "planning";
    currentAgent = "planner";
    console.log("[orchestrator] Phase: PLANNING");
    await db.updateJobStatus(job.id, "planning");

    const planRaw = await spawnClaude(
      "planner",
      buildPlannerPrompt(task),
      targetDir,
    );

    const plan = normalizePlan(parseJson<ExecutionPlan>(planRaw));
    await db.updateJobPlan(job.id, plan);
    console.log(`[orchestrator] 执行计划: ${plan.steps.length} 个步骤`);

    // Step 3: Developer + Reviewer Reflection Loop
    let review: ReviewReport | null = null;
    let attempt = 0;

    while (attempt < config.reflection.maxRetries) {
      attempt++;
      phase = "executing";
      currentAgent = "developer";
      console.log(`\n[orchestrator] Phase: EXECUTING (attempt ${attempt})`);
      await db.updateJobStatus(job.id, "executing");

      const devPrompt =
        attempt === 1
          ? buildDeveloperPrompt(plan)
          : buildFixPrompt(plan, review!);

      await spawnClaude("developer", devPrompt, targetDir);

      // Git commit
      phase = "commit";
      const commitMsg = `feat(wit): ${task.title} [attempt ${attempt}]`;
      const commitHash = await gitManager.commitAll(targetDir, commitMsg);

      if (!commitHash && attempt === 1) {
        throw new Error(`[Phase: ${phase}] Developer 未产生任何文件变更`);
      }

      // Reviewer
      phase = "reviewing";
      currentAgent = "reviewer";
      console.log("[orchestrator] Phase: REVIEWING");
      await db.updateJobStatus(job.id, "reviewing");

      const diff = await gitManager.getDiff(targetDir, branchName);
      const reviewRaw = await spawnClaude(
        "reviewer",
        buildReviewerPrompt(task, diff, plan),
        targetDir,
      );

      try {
        review = normalizeReview(parseJson<ReviewReport>(reviewRaw));
      } catch (parseErr) {
        console.warn(`[orchestrator] Review JSON 解析失败，使用原始输出作为 summary: ${parseErr instanceof Error ? parseErr.message : parseErr}`);
        review = {
          grade: "B",
          issues: [],
          summary: reviewRaw.slice(0, 2000),
        };
      }

      await db.updateJobReview(
        job.id,
        review.grade,
        JSON.stringify(review),
        review.summary,
        attempt,
      );

      console.log(`[orchestrator] 审核评级: ${review.grade} (attempt ${attempt})`);

      if (config.reflection.passGrades.includes(review.grade)) {
        break;
      }

      if (!config.reflection.enabled) {
        break;
      }
    }

    // Step 4: 完成
    phase = "finalizing";
    await db.markJobDone(job.id);

    // Push（如果开启）
    await gitManager.pushBranch(targetDir, branchName);

    // 回调 WIT — 更新任务状态为 ai_completed
    await db.notifyWitComplete(task.id, "done", {
      branch: branchName,
      grade: review?.grade,
      summary: review?.summary,
    });

    // 通知
    await notifier.send({
      title: task.title,
      branch: branchName,
      grade: review?.grade || "?",
      summary: review?.summary || "执行完成",
      attempt,
      issues:
        review?.issues && review.issues.length > 0
          ? review.issues
              .map((i) => `- ${i.file}:${i.line} [${i.severity}] ${i.description}`)
              .join("\n")
          : undefined,
    });

    console.log(`\n[orchestrator] 完成! 分支: ${branchName}, 评级: ${review?.grade}`);

    return {
      title: task.title,
      branch: branchName,
      status: "done",
      grade: review?.grade,
      summary: review?.summary,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const msg = `[Phase: ${phase}]${currentAgent ? ` [Agent: ${currentAgent}]` : ""} ${rawMsg}`;
    console.error(`[orchestrator] 失败:`, msg);
    await db.markJobFailed(job.id, msg);

    // 回调 WIT — 失败时重置任务为 pending
    await db.notifyWitComplete(task.id, "failed", {
      branch: branchName,
      errorMessage: msg,
    });

    // 失败也通知
    if (config.notify.enabled) {
      await notifier.send({
        title: `[失败] ${task.title}`,
        branch: branchName,
        grade: "FAILED",
        summary: `执行失败: ${msg}`,
        attempt: 0,
      });
    }

    return {
      title: task.title,
      branch: branchName,
      status: "failed",
      error: msg,
    };
  }
}

/** @deprecated Use executeTask instead */
export const executeRequirement = executeTask;

// --- Claude CLI spawn ---

// Track all spawned claude children so we can kill them on process exit,
// preventing orphaned claude.exe processes when the scheduler is terminated.
const spawnedChildren = new Set<import("child_process").ChildProcess>();

function killChild(child: import("child_process").ChildProcess): void {
  try {
    if (!child.killed) {
      // tree-kill semantics: kill the whole process group. On Windows,
      // child.kill() only terminates the direct node wrapper, not the
      // underlying claude/node process, so use taskkill /T /F.
      if (process.platform === "win32" && child.pid) {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          shell: true,
        });
      } else {
        child.kill("SIGKILL");
      }
    }
  } catch {
    // ignore — best-effort cleanup
  }
}

function cleanupAllChildren(): void {
  for (const child of spawnedChildren) {
    killChild(child);
  }
  spawnedChildren.clear();
}

// Register exit handlers ONCE so terminating the scheduler (SIGINT/SIGTERM or
// normal exit) kills any in-flight claude subprocesses instead of orphaning them.
let exitHandlersRegistered = false;
function registerExitHandlers(): void {
  if (exitHandlersRegistered) return;
  exitHandlersRegistered = true;
  process.on("SIGINT", () => {
    cleanupAllChildren();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    cleanupAllChildren();
    process.exit(143);
  });
  process.on("exit", () => {
    cleanupAllChildren();
  });
}

// Format a stream-json event into human-readable console lines, so you can
// watch the agent read files / hit retries / produce text in real time —
// instead of staring at a silent buffer for minutes wondering if it's stuck.
function handleStreamEvent(agent: string, evt: any, seen: { count: number }): void {
  seen.count++;
  switch (evt?.type) {
    case "system": {
      if (evt.subtype === "api_retry") {
        console.warn(
          `  [${agent}] ⚠️ 模型后端过载(${evt.error_status ?? "?"} ${evt.error ?? ""})，第 ${evt.attempt}/${evt.max_retries} 次重试...`,
        );
      }
      break;
    }
    case "assistant": {
      for (const block of evt.message?.content ?? []) {
        if (block.type === "tool_use") {
          const detail =
            block.input?.file_path ?? block.input?.pattern ??
            block.input?.path ?? block.input?.command ?? "";
          console.log(
            `  [${agent}] 🔧 ${block.name}${detail ? `: ${String(detail).slice(0, 120)}` : ""}`,
          );
        } else if (block.type === "text" && block.text) {
          console.log(`  [${agent}] 💬 ${block.text.slice(0, 300)}`);
        }
      }
      break;
    }
    default:
      break;
  }
}

async function spawnClaude(
  agent: string,
  prompt: string,
  cwd: string,
): Promise<string> {
  // Strategy: shell:true is required on Windows for .cmd files (npm global CLIs).
  // To avoid shell mangling long prompts, we do NOT pass the prompt as a CLI arg.
  // Instead we omit -p and pipe the prompt via stdin; claude --print reads stdin
  // when no -p is supplied.
  //
  // --output-format stream-json + --verbose: emit newline-delimited JSON events
  // as the agent works (tool calls, API retries, partial text). Without this,
  // claude buffers everything until the end and looks "stuck" while it's really
  // reading code or retrying an overloaded backend. Now every event streams out
  // so you can see exactly what it's doing.
  //
  // --dangerously-skip-permissions: required for headless non-interactive execution;
  // without it Claude Code shows an interactive permission prompt for Write/Edit tools
  // that cannot be answered in a subprocess.
  registerExitHandlers();

  const maxTurns =
    agent === "developer"
      ? config.claude.developerMaxTurns
      : config.claude.maxTurns;

  const args = [
    "--agent", agent,
    "--print",
    "--output-format", "stream-json",
    "--verbose",
    "--max-turns", String(maxTurns),
    ...(config.claude.skipPermissions ? ["--dangerously-skip-permissions"] : []),
  ];

  console.log(`[claude] Spawning: ${agent} (cwd: ${cwd})`);

  // Resolve timeouts for this agent. Developer gets a longer wall-clock cap.
  const idleTimeoutMs = config.claude.idleTimeoutMin * 60_000;
  const maxTimeoutMs =
    (agent === "developer"
      ? config.claude.developerMaxTimeoutMin
      : config.claude.maxTimeoutMin) * 60_000;

  return new Promise((resolve, reject) => {
    const child = spawn(config.claude.command, args, {
      cwd,
      env: { ...process.env },
      stdio: ["pipe", "pipe", "pipe"],
      shell: true,   // required for .cmd files on Windows
    });

    spawnedChildren.add(child);
    const startTime = Date.now();
    let lastActivity = Date.now();
    let finalResult = "";   // final assistant text, captured from the result event
    let fallbackText = "";  // accumulated assistant text, used if no result event
    let stderr = "";
    let settled = false;
    const seen = { count: 0 };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearInterval(idleTimer);
      clearInterval(maxTimer);
      clearInterval(heartbeatTimer);
      spawnedChildren.delete(child);
      fn();
    };

    // Heartbeat: log periodically so you can tell "slow" from "stuck".
    const heartbeatTimer = setInterval(() => {
      const elapsedMin = Math.round((Date.now() - startTime) / 60_000);
      const idleSec = Math.round((Date.now() - lastActivity) / 1000);
      console.log(`[claude] ${agent} 运行中: 已 ${elapsedMin} 分钟, 距上次活动 ${idleSec} 秒, 已收到 ${seen.count} 个事件`);
    }, 120_000);

    // Idle watchdog: kill if no stream events for idleTimeoutMs.
    // Detects a truly hung subprocess (e.g. a blocking `npm run dev`) without
    // killing agents that are slow but still actively producing output.
    const idleTimer = setInterval(() => {
      if (Date.now() - lastActivity >= idleTimeoutMs) {
        const idleMin = Math.round((Date.now() - lastActivity) / 60_000);
        console.error(`[claude] ${agent} 空闲 ${idleMin} 分钟无输出，判定卡死，终止子进程`);
        killChild(child);
        finish(() =>
          reject(
            new Error(
              `${agent} 子进程空闲超过 ${config.claude.idleTimeoutMin} 分钟无输出（疑似执行了阻塞型调用，如 dev server / watch）`,
            ),
          ),
        );
      }
    }, 10_000);

    // Wall-clock backstop: kill if total runtime exceeds maxTimeoutMs.
    const maxTimer = setInterval(() => {
      if (Date.now() - startTime >= maxTimeoutMs) {
        const runMin = Math.round((Date.now() - startTime) / 60_000);
        console.error(`[claude] ${agent} 运行 ${runMin} 分钟达到墙钟上限，终止子进程`);
        killChild(child);
        const capMin =
          agent === "developer"
            ? config.claude.developerMaxTimeoutMin
            : config.claude.maxTimeoutMin;
        finish(() =>
          reject(new Error(`${agent} 子进程运行超过 ${capMin} 分钟墙钟上限`)),
        );
      }
    }, 15_000);

    // Write prompt to stdin, then close it so claude knows input is done
    child.stdin.write(prompt, "utf8");
    child.stdin.end();

    // Parse stream-json line by line as it arrives. Each event resets the idle
    // timer (tool calls and retries count as activity) and surfaces to console.
    const rl = readline.createInterface({ input: child.stdout });
    rl.on("line", (line: string) => {
      lastActivity = Date.now();
      if (!line.trim()) return;
      let evt: any;
      try {
        evt = JSON.parse(line);
      } catch {
        return; // non-JSON line (stray text) — ignore
      }
      handleStreamEvent(agent, evt, seen);
      if (evt.type === "result" && typeof evt.result === "string") {
        finalResult = evt.result;
      } else if (evt.type === "assistant") {
        for (const block of evt.message?.content ?? []) {
          if (block.type === "text" && typeof block.text === "string") {
            fallbackText += block.text;
          }
        }
      }
    });

    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.on("error", (err) => {
      finish(() => reject(new Error(`Failed to spawn claude: ${err.message}`)));
    });

    child.on("close", (code) => {
      finish(() => {
        if (code === 0) {
          resolve((finalResult || fallbackText).trim());
        } else {
          reject(
            new Error(
              `claude --agent ${agent} exited with code ${code}\nstderr: ${stderr}`,
            ),
          );
        }
      });
    });
  });
}

// --- Prompt builders ---
// NOTE: Output format constraints are defined in agents/*.md files.
// These functions only provide task-specific context data.

function buildPlannerPrompt(task: WitTask): string {
  const parts = [`# 任务: ${task.title}\n`];

  if (task.cursorInstruction) {
    parts.push("## WIT 编译指令\n");
    parts.push(task.cursorInstruction);
    parts.push("");
  }

  if (task.project?.fileTree) {
    parts.push("## 项目目录结构\n");
    parts.push(task.project.fileTree.slice(0, 5000));
    parts.push("");
  }

  parts.push("请根据以上信息制定编码执行计划。严格按照你的输出格式要求输出 JSON。");
  return parts.join("\n");
}

function buildDeveloperPrompt(plan: ExecutionPlan): string {
  return [
    "# 执行计划\n",
    "请按以下计划编码：\n",
    JSON.stringify(plan, null, 2),
    "\n参考 keyFiles 中的文件了解项目风格，然后逐步实现 steps 中的每个步骤。",
  ].join("\n");
}

function buildFixPrompt(plan: ExecutionPlan, review: ReviewReport): string {
  const issues = review.issues ?? [];
  const issueList = issues
    .filter((i) => i.severity !== "info")
    .map((i) => `- ${i.file}:${i.line} [${i.severity}] ${i.description}\n  建议: ${i.suggestion}`)
    .join("\n");

  return [
    "# 审核修正\n",
    `上一轮审核评级: ${review.grade}\n`,
    "## 需要修改的问题\n",
    issueList,
    "\n## 原始执行计划（供参考）\n",
    JSON.stringify(plan, null, 2),
    "\n请只修改被指出的问题，不要重构未提及的代码。",
  ].join("\n");
}

function buildReviewerPrompt(
  task: WitTask,
  diff: string,
  plan: ExecutionPlan,
): string {
  const acceptance = plan.steps.map((s) => ({ file: s.file, acceptance: s.acceptance }));

  return [
    `# 代码审核: ${task.title}\n`,
    "## Git Diff\n",
    "```diff",
    diff.slice(0, 30000),
    "```\n",
    "## 执行计划（验收标准参考）\n",
    JSON.stringify(acceptance, null, 2),
    "\n请审核以上代码变更并严格按照你的输出格式要求输出 JSON。",
  ].join("\n");
}

// --- Helpers ---

function normalizeReview(raw: ReviewReport): ReviewReport {
  return {
    grade: raw.grade ?? "D",
    issues: Array.isArray(raw.issues) ? raw.issues : [],
    summary: raw.summary ?? "",
  };
}

function normalizePlan(raw: ExecutionPlan): ExecutionPlan {
  return {
    title: raw.title ?? "",
    steps: Array.isArray(raw.steps) ? raw.steps : [],
    risks: Array.isArray(raw.risks) ? raw.risks : [],
    keyFiles: Array.isArray(raw.keyFiles) ? raw.keyFiles : [],
    estimatedFiles: raw.estimatedFiles ?? 0,
  };
}

function parseJson<T>(raw: string): T {
  // Strip markdown code fences if present
  const jsonMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  const content = jsonMatch ? jsonMatch[1] : raw;

  // Find first { or [
  const startIdx = content.search(/[{\[]/);
  if (startIdx === -1) {
    throw new Error(`无法从输出中解析 JSON:\n${raw.slice(0, 500)}`);
  }

  const jsonStr = content.slice(startIdx);

  // First try strict parse, then fall back to jsonrepair for common LLM issues
  // (unescaped quotes inside strings, trailing commas, etc.)
  try {
    return JSON.parse(jsonStr);
  } catch {
    try {
      return JSON.parse(jsonrepair(jsonStr));
    } catch (e) {
      throw new Error(`JSON 解析失败: ${e}\n原始内容:\n${content.slice(0, 500)}`);
    }
  }
}
