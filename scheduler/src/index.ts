import "dotenv/config";
import { existsSync, mkdirSync, copyFileSync, readdirSync } from "fs";
import { join, resolve } from "path";
import { homedir } from "os";
import cron from "node-cron";
import express from "express";
import { config } from "./config.js";
import * as db from "./db.js";
import { executeTask, type ExecutionResult } from "./orchestrator.js";
import { sendBatchSummary, type BatchResult } from "./notifier.js";

const app = express();
app.use(express.json());

let runningCount = 0;

// --- CLI Commands ---

const [, , command, ...args] = process.argv;

if (command === "dispatch") {
  const taskId = args[0];
  if (!taskId) {
    console.error("用法: tsx src/index.ts dispatch <taskId>");
    process.exit(1);
  }

  console.log(`[scheduler] 手动派发任务: ${taskId}`);
  const tasks = await db.getPendingTasks();
  const task = tasks.find(
    (t) => t.id === taskId || t.id.startsWith(taskId),
  );

  if (!task) {
    console.error(`[scheduler] 未找到待执行的任务 (id: ${taskId})`);
    console.error("[scheduler] 可能原因: 任务不是 pending 状态，或已在 scheduler_jobs 中");
    process.exit(1);
  }

  await executeTask(task);
  await db.sql.end();
  process.exit(0);
}

if (command === "dispatch-all") {
  console.log("[scheduler] 派发所有待执行任务");
  const tasks = await db.getPendingTasks();

  if (tasks.length === 0) {
    console.log("[scheduler] 没有待处理的任务");
    await db.sql.end();
    process.exit(0);
  }

  console.log(`[scheduler] 发现 ${tasks.length} 个待处理任务`);
  for (const task of tasks) {
    console.log(`  - ${task.title} (${task.id.slice(0, 8)})`);
  }

  for (const task of tasks.slice(0, config.polling.maxConcurrent)) {
    await executeTask(task);
  }

  await db.sql.end();
  process.exit(0);
}

if (command === "run-tonight") {
  console.log("[scheduler] 夜间批量执行模式");
  const startTime = new Date();
  const tasks = await db.getPendingTasks();

  if (tasks.length === 0) {
    console.log("[scheduler] 没有待处理的任务");
    await db.sql.end();
    process.exit(0);
  }

  console.log(`[scheduler] 发现 ${tasks.length} 个待处理任务，开始串行执行...\n`);
  for (const task of tasks) {
    console.log(`  - ${task.title} (${task.id.slice(0, 8)})`);
  }
  console.log("");

  const results: BatchResult[] = [];

  for (const task of tasks) {
    const result = await executeTask(task);
    results.push(result);
    console.log(`\n[scheduler] 进度: ${results.length}/${tasks.length} — ${result.title}: ${result.status}\n`);
  }

  console.log("\n[scheduler] 全部执行完毕，发送汇总通知...");
  await sendBatchSummary(results, startTime);

  const succeeded = results.filter((r) => r.status === "done").length;
  const failed = results.filter((r) => r.status === "failed").length;
  console.log(`\n[scheduler] 汇总: ${succeeded} 成功, ${failed} 失败 (共 ${results.length} 个)`);

  await db.sql.end();
  process.exit(0);
}

if (command === "list") {
  const tasks = await db.getPendingTasks();
  console.log(`\n待处理的任务 (${tasks.length} 个):\n`);
  for (const task of tasks) {
    console.log(`  [${task.id.slice(0, 8)}] ${task.title} (项目: ${task.project?.name})`);
  }
  await db.sql.end();
  process.exit(0);
}

if (command === "install-agents") {
  const agentsDir = resolve(import.meta.dirname, "..", "agents");
  const targetDir = join(homedir(), ".claude", "agents");

  if (!existsSync(agentsDir)) {
    console.error(`[agents] 源目录不存在: ${agentsDir}`);
    process.exit(1);
  }

  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }

  const files = readdirSync(agentsDir).filter((f) => f.endsWith(".md"));
  for (const file of files) {
    copyFileSync(join(agentsDir, file), join(targetDir, file));
    console.log(`  ✓ ${file}`);
  }

  console.log(`\n[agents] 已安装 ${files.length} 个 agent 到 ${targetDir}`);
  process.exit(0);
}

// --- Cron + HTTP Server Mode (default) ---

if (!command || command === "serve") {
  console.log("[scheduler] WIT Scheduler 启动");
  console.log(`[scheduler] WIT 地址: ${config.wit.baseUrl}`);
  console.log(`[scheduler] 工作区: ${config.workspace.root}`);
  console.log(`[scheduler] 轮询: ${config.polling.cron}`);
  console.log(`[scheduler] 并发上限: ${config.polling.maxConcurrent}`);
  console.log(`[scheduler] autoPush: ${config.git.autoPush}`);
  console.log(`[scheduler] Reflection: ${config.reflection.enabled} (max ${config.reflection.maxRetries})`);
  console.log("");

  // HTTP API for manual dispatch
  app.post("/dispatch/:taskId", async (req, res) => {
    const { taskId } = req.params;

    if (runningCount >= config.polling.maxConcurrent) {
      res.status(429).json({ error: "达到并发上限" });
      return;
    }

    const tasks = await db.getPendingTasks();
    const target = tasks.find((t) => t.id === taskId);

    if (!target) {
      res.status(404).json({ error: "未找到待处理任务" });
      return;
    }

    runningCount++;
    executeTask(target)
      .catch((err) => console.error(`[http] 执行失败:`, err))
      .finally(() => { runningCount--; });

    res.json({ message: "已派发", taskId, branch: `${config.git.branchPrefix}task-${taskId.slice(0, 8)}` });
  });

  app.get("/status", (_req, res) => {
    res.json({
      running: runningCount,
      maxConcurrent: config.polling.maxConcurrent,
      autoPush: config.git.autoPush,
      reflection: config.reflection.enabled,
    });
  });

  const PORT = process.env.SCHEDULER_PORT || 3001;
  const server = app.listen(PORT, () => {
    console.log(`[scheduler] HTTP 接口: http://localhost:${PORT}`);
    console.log(`[scheduler] POST /dispatch/:taskId — 手动派发`);
    console.log(`[scheduler] GET /status — 查看状态`);
    console.log("");

    // Single-instance enforcement: only register the cron AFTER we successfully
    // bind the port. If another scheduler already holds this port, we exit in
    // the 'error' handler below and never schedule a cron — preventing two
    // instances from racing on the same task and spawning duplicate agents
    // in the same repo (which caused git-lock contention and apparent hangs).
    cron.schedule(config.polling.cron, async () => {
      if (runningCount >= config.polling.maxConcurrent) {
        console.log("[cron] 达到并发上限，跳过本轮");
        return;
      }

      try {
        const tasks = await db.getPendingTasks();
        if (tasks.length === 0) return;

        const available = config.polling.maxConcurrent - runningCount;
        const batch = tasks.slice(0, available);

        console.log(`[cron] 发现 ${tasks.length} 个待处理任务，本轮处理 ${batch.length} 个`);

        for (const task of batch) {
          runningCount++;
          executeTask(task)
            .catch((err) => console.error(`[cron] 执行失败:`, err))
            .finally(() => { runningCount--; });
        }
      } catch (err) {
        console.error("[cron] 轮询出错:", err);
      }
    });

    console.log("[scheduler] 调度已启动（单实例模式）");
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(`[scheduler] 端口 ${PORT} 已被占用，另一个 scheduler 实例正在运行。`);
      console.error("[scheduler] 本进程退出，避免重复调度。如需重启请先: pnpm stop");
      process.exit(1);
    }
    console.error("[scheduler] HTTP 服务启动失败:", err);
    process.exit(1);
  });
}
