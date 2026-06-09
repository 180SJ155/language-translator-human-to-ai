import { spawn } from "child_process";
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

      review = normalizeReview(parseJson<ReviewReport>(reviewRaw));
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
  // --dangerously-skip-permissions: required for headless non-interactive execution;
  // without it Claude Code shows an interactive permission prompt for Write/Edit tools
  // that cannot be answered in a subprocess.
  const maxTurns =
    agent === "developer"
      ? config.claude.developerMaxTurns
      : config.claude.maxTurns;

  const args = [
    "--agent", agent,
    "--print",
    "--max-turns", String(maxTurns),
    ...(config.claude.skipPermissions ? ["--dangerously-skip-permissions"] : []),
  ];

  console.log(`[claude] Spawning: ${agent} (cwd: ${cwd})`);

  return new Promise((resolve, reject) => {
    const child = spawn(config.claude.command, args, {
      cwd,
      env: { ...process.env },
      stdio: ["pipe", "pipe", "pipe"],
      shell: true,   // required for .cmd files on Windows
    });

    // Write prompt to stdin, then close it so claude knows input is done
    child.stdin.write(prompt, "utf8");
    child.stdin.end();

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data: Buffer) => {
      const chunk = data.toString();
      stdout += chunk;
      process.stdout.write(`  [${agent}] ${chunk}`);
    });

    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to spawn claude: ${err.message}`));
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(
          new Error(
            `claude --agent ${agent} exited with code ${code}\nstderr: ${stderr}`,
          ),
        );
      }
    });
  });
}

// --- Prompt builders ---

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

  parts.push("请分析以上信息，输出 JSON 格式的执行计划。\n");
  parts.push("**重要：你的回复必须只包含一个 JSON 对象，不要包含任何 markdown、解释文字或代码块标记。**\n");
  parts.push("格式示例：\n");
  parts.push(JSON.stringify({
    title: "任务标题",
    steps: [
      {order: 1, action: "modify", file: "src/xxx.ts", description: "做什么", dependencies: [], acceptance: "验收标准"},
    ],
    risks: ["可能的风险"],
    keyFiles: ["需要参考的文件"],
    estimatedFiles: 3,
  }, null, 2));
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
  return [
    `# 代码审核: ${task.title}\n`,
    "## Git Diff\n",
    "```diff",
    diff.slice(0, 30000),
    "```\n",
    "## 执行计划（验收标准参考）\n",
    JSON.stringify(plan.steps.map((s) => ({ file: s.file, acceptance: s.acceptance })), null, 2),
    "\n请审核以上代码变更，输出 JSON 格式的审核报告。",
    "\n**重要：你的回复必须只包含一个 JSON 对象，不要包含任何 markdown、解释文字或代码块标记。**",
    "\n格式示例：",
    "\n" + JSON.stringify({grade: "A", issues: [{file: "src/xxx.ts", line: 10, severity: "info", description: "描述", suggestion: "建议"}], summary: "总结"}, null, 2),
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
