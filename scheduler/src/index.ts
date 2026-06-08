import "dotenv/config";
import cron from "node-cron";
import express from "express";
import { config } from "./config.js";
import * as db from "./db.js";
import { executeRequirement } from "./orchestrator.js";

const app = express();
app.use(express.json());

let runningCount = 0;

// --- CLI Commands ---

const [, , command, ...args] = process.argv;

if (command === "dispatch") {
  const requirementId = args[0];
  if (!requirementId) {
    console.error("用法: tsx src/index.ts dispatch <requirementId>");
    process.exit(1);
  }

  console.log(`[scheduler] 手动派发需求: ${requirementId}`);
  const reqs = await db.getCompiledRequirements();
  const req = reqs.find(
    (r) => r.id === requirementId || r.id.startsWith(requirementId),
  );

  if (!req) {
    console.error(`[scheduler] 未找到 compiled 状态的需求 (id: ${requirementId})`);
    console.error("[scheduler] 可能原因: 需求不是 compiled 状态，或已在 scheduler_jobs 中");
    process.exit(1);
  }

  await executeRequirement(req);
  await db.sql.end();
  process.exit(0);
}

if (command === "dispatch-all") {
  console.log("[scheduler] 派发所有未处理的 compiled 需求");
  const reqs = await db.getCompiledRequirements();

  if (reqs.length === 0) {
    console.log("[scheduler] 没有待处理的需求");
    await db.sql.end();
    process.exit(0);
  }

  console.log(`[scheduler] 发现 ${reqs.length} 个待处理需求`);
  for (const req of reqs) {
    console.log(`  - ${req.title} (${req.id.slice(0, 8)})`);
  }

  for (const req of reqs.slice(0, config.polling.maxConcurrent)) {
    await executeRequirement(req);
  }

  await db.sql.end();
  process.exit(0);
}

if (command === "list") {
  const reqs = await db.getCompiledRequirements();
  console.log(`\n待处理的 compiled 需求 (${reqs.length} 个):\n`);
  for (const req of reqs) {
    console.log(`  [${req.id.slice(0, 8)}] ${req.title} (项目: ${req.project?.name})`);
  }
  await db.sql.end();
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

  // Cron job
  cron.schedule(config.polling.cron, async () => {
    if (runningCount >= config.polling.maxConcurrent) {
      console.log("[cron] 达到并发上限，跳过本轮");
      return;
    }

    try {
      const reqs = await db.getCompiledRequirements();
      if (reqs.length === 0) return;

      const available = config.polling.maxConcurrent - runningCount;
      const batch = reqs.slice(0, available);

      console.log(`[cron] 发现 ${reqs.length} 个待处理需求，本轮处理 ${batch.length} 个`);

      for (const req of batch) {
        runningCount++;
        executeRequirement(req)
          .catch((err) => console.error(`[cron] 执行失败:`, err))
          .finally(() => { runningCount--; });
      }
    } catch (err) {
      console.error("[cron] 轮询出错:", err);
    }
  });

  // HTTP API for manual dispatch
  app.post("/dispatch/:requirementId", async (req, res) => {
    const { requirementId } = req.params;

    if (runningCount >= config.polling.maxConcurrent) {
      res.status(429).json({ error: "达到并发上限" });
      return;
    }

    const reqs = await db.getCompiledRequirements();
    const target = reqs.find((r) => r.id === requirementId);

    if (!target) {
      res.status(404).json({ error: "未找到待处理需求" });
      return;
    }

    runningCount++;
    executeRequirement(target)
      .catch((err) => console.error(`[http] 执行失败:`, err))
      .finally(() => { runningCount--; });

    res.json({ message: "已派发", requirementId, branch: `${config.git.branchPrefix}req-${requirementId.slice(0, 8)}` });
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
  app.listen(PORT, () => {
    console.log(`[scheduler] HTTP 接口: http://localhost:${PORT}`);
    console.log(`[scheduler] POST /dispatch/:id — 手动派发`);
    console.log(`[scheduler] GET /status — 查看状态`);
    console.log("");
  });
}
