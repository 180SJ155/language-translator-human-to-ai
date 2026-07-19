/**
 * BullMQ Worker 独立入口。
 *
 * 该进程与 Next.js 应用分开运行，专门消费 `analysis` 队列里的长耗时 AI 分析任务。
 *
 * 启动方式（任选其一）：
 *   pnpm exec tsx worker.ts
 *   pnpm exec ts-node worker.ts
 *
 * 依赖环境变量（REDIS_URL / DATABASE_URL / AI 服务商配置等），因此先加载 .env。
 */
import {config} from "dotenv";

// 必须在导入任何读取 process.env 的模块（如 db、redis）之前加载环境变量。
config({path: ".env.local"});
config();

import type {AnalysisJobData} from "@/lib/queue/analysis-queue";

async function main() {
  const {Worker} = await import("bullmq");
  const {ANALYSIS_QUEUE_NAME} = await import("@/lib/queue/analysis-queue");
  const {createRedisConnection} = await import("@/lib/queue/redis");
  const {runRequirementAnalysis} = await import("@/lib/analysis/run-analysis");

  const connection = createRedisConnection();

  const worker = new Worker<AnalysisJobData>(
    ANALYSIS_QUEUE_NAME,
    async (job) => {
      console.log(
        `[worker] processing job ${job.id} requirement=${job.data.requirementId}`,
      );
      return runRequirementAnalysis(job.data.requirementId, (p) =>
        job.updateProgress(p),
      );
    },
    {connection, concurrency: 2},
  );

  worker.on("completed", (job) => {
    console.log(`[worker] job ${job.id} completed`);
  });

  worker.on("failed", (job, err) => {
    console.error(`[worker] job ${job?.id} failed:`, err);
  });

  worker.on("error", (err) => {
    console.error("[worker] error:", err);
  });

  console.log(`[worker] listening on queue "${ANALYSIS_QUEUE_NAME}"`);

  const shutdown = async () => {
    console.log("[worker] shutting down...");
    await worker.close();
    await connection.quit();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});
