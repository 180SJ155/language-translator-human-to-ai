 import { jsonrepair } from "jsonrepair";
import { config } from "../config.js";
import * as gitManager from "../git-manager.js";
import * as db from "../db.js";
import { spawnClaude, ClaudeError } from "../claude/runner.js";
import { detectHarness } from "../harness/probe.js";
import { runVerification, summarizeVerification } from "../harness/verify.js";
import { ensureDependencies } from "../harness/install.js";
import { preparePrototypes, type FetchedPrototype } from "../prototype-fetcher.js";
import { LoopController } from "./budget.js";
import { selectAgent } from "./agent-select.js";
import {
  buildPlannerPrompt,
  buildImplementPrompt,
  buildFixPrompt,
  buildReviewerPrompt,
  formatVerifyFailures,
  formatReviewIssues,
} from "./context.js";
import type {
  WitTask,
  ExecutionPlan,
  ReviewReport,
  VerificationHarness,
  VerificationResult,
  IterationRecord,
  LoopFeedback,
} from "../types.js";

export interface ExecutionResult {
  title: string;
  branch: string;
  status: "done" | "failed";
  grade?: string;
  summary?: string;
  error?: string;
}

/**
 * 自主 Agent Loop（verify-driven 主循环），替换旧的 review-driven 流水线。
 *
 * 目标循环：
 *   拉取任务(role+acceptance) → 探测 Harness → Planner 规划 →
 *   角色 Agent 执行 → commit → 确定性验证(Harness) →
 *     失败: 把真实报错喂回 → 预算/无进展检测 → 再执行 or 升级
 *     全绿: Reviewer 评审(仅在绿后) → 通过则 push+回调；否则把意见喂回
 */
export async function runAgentLoop(task: WitTask): Promise<ExecutionResult> {
  const projectName = task.project?.name;
  if (!projectName) {
    throw new Error(`任务 ${task.id} 没有关联项目`);
  }

  const targetDir = gitManager.resolveProjectDir(projectName, task.project?.repoUrl);
  const branchName = `${config.git.branchPrefix}task-${task.id.slice(0, 8)}`;
  const agentName = selectAgent(task.role);

  console.log(`\n${"=".repeat(60)}`);
  console.log(`[agent-loop] 开始执行任务: ${task.title}`);
  console.log(`[agent-loop] 角色/Agent: ${task.role ?? "fullstack"} → ${agentName}`);
  console.log(`[agent-loop] 目标目录: ${targetDir}`);
  console.log(`[agent-loop] 分支: ${branchName}`);
  console.log(`${"=".repeat(60)}\n`);

  const job = await db.createJob(task.id, branchName);
  let phase = "init";
  let currentAgent = "";

  const iterations: IterationRecord[] = [];
  let lastVerification: VerificationResult[] = [];
  let review: ReviewReport | null = null;

  await db.setTaskInProgress(task.id);

  try {
    // Step 0 & 1: 仓库与分支
    phase = "repo-setup";
    await gitManager.ensureRepo(targetDir, task.project?.repoUrl);
    phase = "branch-setup";
    await gitManager.checkoutNewBranch(targetDir, branchName);

    // Step 1.5: 拉关联原型 source 到 workDir/.wit/prototypes/（Planner 前完成）
    // 用户的需求：原型作为"附件"挂在任务上，AI 只看标题（节省 token），
    // 需要看完整 source 时通过 `cat .wit/prototypes/{id}.html` 按需读取。
    phase = "fetch-prototypes";
    const prototypeRefs = task.prototypeIds && task.prototypeIds.length > 0
      ? task.prototypeIds
      : (task.prototypes ?? []).map((p) => p.id);
    const fetchedPrototypes: FetchedPrototype[] = await preparePrototypes(
      prototypeRefs,
      targetDir,
    );
    if (fetchedPrototypes.length > 0) {
      console.log(
        `[agent-loop] 关联原型 ${fetchedPrototypes.length} 个已就位: ${fetchedPrototypes.map((p) => `${p.title} v${p.version}`).join(", ")}`,
      );
    }

    // Step 2: 探测验证 Harness（确定性脚手架）
    phase = "probe";
    const harness: VerificationHarness = config.harness.enabled
      ? detectHarness(targetDir)
      : { ecosystem: "unknown", steps: [], detected: false, notes: ["Harness 已禁用"] };
    console.log(
      `[agent-loop] Harness: ${harness.ecosystem} | 步骤: ${harness.steps.map((s) => s.kind).join(", ") || "无"}`,
    );
    harness.notes.forEach((n) => console.log(`[agent-loop]   · ${n}`));

    // Step 3: 首跑装依赖（验证前置条件）
    if (harness.detected && config.harness.installDeps) {
      phase = "install-deps";
      const installResult = await ensureDependencies(targetDir, harness);
      if (installResult && !installResult.passed) {
        console.warn(
          `[agent-loop] 依赖安装未成功（继续，验证阶段可能失败）: ${installResult.command}`,
        );
      }
    }

    // Step 4: Planner 规划（把 acceptance 转为可验证项）
    phase = "planning";
    currentAgent = "planner";
    console.log("[agent-loop] Phase: PLANNING");
    await db.updateJobStatus(job.id, "planning");
    const planRaw = await spawnClaude(
      "planner",
      buildPlannerPrompt(task, harness, fetchedPrototypes),
      targetDir,
      { jobId: job.id, taskId: task.id, iteration: 0 },
    );
    const plan = normalizePlan(parseJson<ExecutionPlan>(planRaw));
    await db.updateJobPlan(job.id, plan);
    console.log(`[agent-loop] 执行计划: ${plan.steps.length} 个步骤`);

    // Step 5: verify-driven 循环
    const controller = new LoopController(config.loop);
    let feedback: LoopFeedback | null = null;

    while (true) {
      const cont = controller.canContinue();
      if (!cont.ok) {
        throw new Error(`循环预算耗尽，升级人工(HITL): ${cont.reason}`);
      }
      const iterationNo = controller.nextIteration();

      // 5a: 角色 Agent 执行
      phase = "executing";
      currentAgent = agentName;
      console.log(`\n[agent-loop] Phase: EXECUTING (iter ${iterationNo}, agent ${agentName})`);
      await db.updateJobStatus(job.id, "executing");
      const implPrompt = feedback
        ? buildFixPrompt(task, plan, feedback, harness)
        : buildImplementPrompt(task, plan, harness);
      await spawnClaude(agentName, implPrompt, targetDir, {
        jobId: job.id,
        taskId: task.id,
        iteration: iterationNo,
      });

      // 5b: commit
      phase = "commit";
      const commitMsg = `feat(wit): ${task.title} [iter ${iterationNo}]`;
      const commitHash = await gitManager.commitAll(targetDir, commitMsg);
      if (!commitHash && iterationNo === 1) {
        throw new Error(`[Phase: ${phase}] Agent 未产生任何文件变更`);
      }

      // 5c: 确定性验证（主闸门）
      let verification: VerificationResult[] = [];
      let verifyPassed = true;
      if (harness.detected && harness.steps.length > 0) {
        phase = "verifying";
        console.log("[agent-loop] Phase: VERIFYING");
        await db.updateJobStatusSafe(job.id, "verifying");
        verification = await runVerification(targetDir, harness);
        lastVerification = verification;
        verifyPassed = verification.every((r) => r.passed || r.skipped);
        console.log(`[agent-loop] 验证结果: ${summarizeVerification(verification)}`);
      }

      // 5d: 验证失败 → 反馈真实报错并继续/升级
      if (!verifyPassed) {
        feedback = { kind: "verify", content: formatVerifyFailures(verification) };
        const signature = computeVerifySignature(verification);
        iterations.push({
          iteration: iterationNo,
          agent: agentName,
          committed: Boolean(commitHash),
          commitHash,
          verification,
          verifyPassed: false,
          progressSignature: signature,
        });
        await db.updateJobIterations(job.id, iterations);

        if (controller.recordNoProgress(signature)) {
          throw new Error(
            "连续多轮验证错误相同，判定无进展，升级人工(HITL)。最近验证: " +
              summarizeVerification(verification),
          );
        }
        console.log("[agent-loop] 验证未通过，将报错喂回 Agent 进入下一轮");
        continue;
      }

      // 5e: 验证全绿 → Reviewer 评审（仅在绿后运行）
      // 阶段级恢复：reviewer prompt 含 30k diff，触发 context overflow（permanent）
      // 时按 30k→15k→5k 三档瘦身重试，避免因 prompt 过大直接 fail job。
      phase = "reviewing";
      currentAgent = "reviewer";
      console.log("[agent-loop] Phase: REVIEWING (验证已全绿)");
      await db.updateJobStatus(job.id, "reviewing");
      const diff = await gitManager.getDiff(targetDir, branchName);

      const SHRINK_LEVELS = [30000, 15000, 5000];
      let reviewRaw: string | null = null;
      let lastReviewErr: unknown = null;

      for (let level = 0; level < SHRINK_LEVELS.length; level++) {
        try {
          reviewRaw = await spawnClaude(
            "reviewer",
            buildReviewerPrompt(task, diff, plan, verification, {
              diffMaxChars: SHRINK_LEVELS[level],
            }),
            targetDir,
            { jobId: job.id, taskId: task.id, iteration: iterationNo },
          );
          break;
        } catch (err) {
          lastReviewErr = err;
          if (
            err instanceof ClaudeError &&
            err.category === "permanent" &&
            level < SHRINK_LEVELS.length - 1
          ) {
            console.warn(
              `[agent-loop] reviewer prompt 触发 context overflow（level ${level}），shrink diff 至 ${SHRINK_LEVELS[level + 1]} 字符重试`,
            );
            continue;
          }
          throw err; // 其他 category 直接抛给顶层 catch
        }
      }

      if (!reviewRaw) {
        throw lastReviewErr ?? new Error("reviewer 无输出");
      }
      try {
        review = normalizeReview(parseJson<ReviewReport>(reviewRaw));
      } catch (parseErr) {
        console.warn(
          `[agent-loop] Review JSON 解析失败，使用原始输出作为 summary: ${parseErr instanceof Error ? parseErr.message : parseErr}`,
        );
        review = { grade: "B", issues: [], summary: reviewRaw.slice(0, 2000) };
      }
      await db.updateJobReview(
        job.id,
        review.grade,
        JSON.stringify(review),
        review.summary,
        iterationNo,
      );
      console.log(`[agent-loop] 审核评级: ${review.grade} (iter ${iterationNo})`);

      const reviewSignature = computeReviewSignature(review);
      iterations.push({
        iteration: iterationNo,
        agent: agentName,
        committed: Boolean(commitHash),
        commitHash,
        verification,
        verifyPassed: true,
        reviewGrade: review.grade,
        reviewSummary: review.summary,
        progressSignature: reviewSignature,
      });
      await db.updateJobIterations(job.id, iterations);

      // 通过 → 成功退出
      if (config.reflection.passGrades.includes(review.grade)) break;
      // 关闭 reflection → 单轮即止
      if (!config.reflection.enabled) break;

      // 未通过 → 把评审意见喂回，检测无进展
      feedback = { kind: "review", content: formatReviewIssues(review) };
      if (controller.recordNoProgress(reviewSignature)) {
        throw new Error(
          `连续多轮评审未通过且问题相同，判定无进展，升级人工(HITL)。最近评级: ${review.grade}`,
        );
      }
      console.log("[agent-loop] 评审未通过，将评审意见喂回 Agent 进入下一轮");
    }

    // Step 6: 完成
    phase = "finalizing";
    await db.markJobDone(job.id);
    await gitManager.pushBranch(targetDir, branchName);

    const verifySummary = lastVerification.length
      ? `验证: ${summarizeVerification(lastVerification)}`
      : "无验证步骤";

    // 通知职责已上移到 Web 端集中式通知中心：complete 回调后由服务端
    // 根据 assignee 的通知偏好精准推送（见 wit-app/src/lib/notify/wecom.ts）。
    void verifySummary;
    await db.notifyWitComplete(task.id, "done", {
      branch: branchName,
      grade: review?.grade,
      summary: `${review?.summary || "执行完成"}\n${verifySummary}`,
    });

    console.log(
      `\n[agent-loop] 完成! 分支: ${branchName}, 评级: ${review?.grade}, 迭代: ${controller.iteration}`,
    );

    return {
      title: task.title,
      branch: branchName,
      status: "done",
      grade: review?.grade,
      summary: review?.summary,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const categoryTag =
      err instanceof ClaudeError ? `[Category: ${err.category}]` : "";
    const msg = `[Phase: ${phase}]${currentAgent ? ` [Agent: ${currentAgent}]` : ""}${categoryTag ? ` ${categoryTag}` : ""} ${rawMsg}`;
    console.error(`[agent-loop] 失败:`, msg);

    const failureReport =
      lastVerification.length > 0
        ? `${msg}\n最近验证: ${summarizeVerification(lastVerification)}`
        : msg;

    await db.markJobFailed(job.id, failureReport);
    await db.updateJobIterations(job.id, iterations);

    // 通知职责已上移到 Web 端集中式通知中心（见 complete 回调）。
    await db.notifyWitComplete(task.id, "failed", {
      branch: branchName,
      errorMessage: failureReport,
    });

    return {
      title: task.title,
      branch: branchName,
      status: "failed",
      error: failureReport,
    };
  }
}

// ── progress signatures（无进展检测用）─────────────────

function computeVerifySignature(results: VerificationResult[]): string {
  return results
    .filter((r) => !r.passed && !r.skipped)
    .map((r) => `${r.kind}:${r.exitCode}:${normalizeErrorText(r.output)}`)
    .join("|");
}

function computeReviewSignature(review: ReviewReport): string {
  const issues = (review.issues ?? [])
    .filter((i) => i.severity !== "info")
    .map((i) => `${i.file}:${i.line}:${i.description}`)
    .sort()
    .join("|");
  return `${review.grade}#${issues}`;
}

/** 归一化报错文本用于比较：去掉行号/耗时/路径等易变部分 */
function normalizeErrorText(output: string): string {
  return output
    .replace(/\d+/g, "#") // 行号、耗时数字
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

// ── JSON parsing helpers（自 orchestrator.ts 迁移）──────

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
  const jsonMatch = raw.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
  const content = jsonMatch ? jsonMatch[1] : raw;

  const startIdx = content.search(/[{\[]/);
  if (startIdx === -1) {
    throw new Error(`无法从输出中解析 JSON:\n${raw.slice(0, 500)}`);
  }

  const jsonStr = content.slice(startIdx);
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
