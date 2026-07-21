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
import type {PrototypeJobData} from "@/lib/queue/prototype-queue";
import type {KpiJobData} from "@/lib/queue/kpi-queue";

async function main() {
  const {Worker} = await import("bullmq");
  const {ANALYSIS_QUEUE_NAME} = await import("@/lib/queue/analysis-queue");
  const {PROTOTYPE_QUEUE_NAME} = await import("@/lib/queue/prototype-queue");
  const {KPI_QUEUE_NAME, scheduleDailyKpiRollup} = await import(
    "@/lib/queue/kpi-queue"
  );
  const {createRedisConnection} = await import("@/lib/queue/redis");
  const {runRequirementAnalysis} = await import("@/lib/analysis/run-analysis");
  const {
    runPrototypeGeneration,
    runPrototypeRevision,
  } = await import("@/lib/prototype/generate");
  const {rollupDailyKpi} = await import("@/lib/kpi/rollup");

  const connection = createRedisConnection();

  const analysisWorker = new Worker<AnalysisJobData>(
    ANALYSIS_QUEUE_NAME,
    async (job) => {
      console.log(
        `[worker] processing analysis job ${job.id} requirement=${job.data.requirementId}`,
      );
      return runRequirementAnalysis(job.data.requirementId, (p) =>
        job.updateProgress(p),
      );
    },
    {connection, concurrency: 2},
  );

  const prototypeWorker = new Worker<PrototypeJobData>(
    PROTOTYPE_QUEUE_NAME,
    async (job) => {
      console.log(
        `[worker] processing prototype job ${job.id} prototype=${job.data.prototypeId} mode=${job.data.mode || "generate"}`,
      );
      if (job.data.mode === "revise") {
        return runPrototypeRevision(
          job.data.prototypeId,
          job.data.instruction || "",
          job.data.selectedElement ?? null,
        );
      }
      return runPrototypeGeneration(job.data.prototypeId);
    },
    {connection, concurrency: 1},
  );

  const kpiWorker = new Worker<KpiJobData>(
    KPI_QUEUE_NAME,
    async (job) => {
      console.log(
        `[worker] processing kpi rollup job ${job.id} date=${job.data.date || "yesterday"}`,
      );
      const result = await rollupDailyKpi(job.data.date);
      return result;
    },
    {connection, concurrency: 1},
  );

  const handleCompleted = (label: string) => (job: {id?: string}) =>
    console.log(`[worker] ${label} job ${job.id} completed`);
  const handleFailed =
    (label: string) => (job: {id?: string} | undefined, err: Error) =>
      console.error(`[worker] ${label} job ${job?.id} failed:`, err);
  const handleError = (label: string) => (err: Error) =>
    console.error(`[worker] ${label} error:`, err);

  analysisWorker.on("completed", handleCompleted("analysis"));
  analysisWorker.on("failed", handleFailed("analysis"));
  analysisWorker.on("error", handleError("analysis"));

  prototypeWorker.on("completed", handleCompleted("prototype"));
  prototypeWorker.on("failed", handleFailed("prototype"));
  prototypeWorker.on("error", handleError("prototype"));

  kpiWorker.on("completed", handleCompleted("kpi"));
  kpiWorker.on("failed", handleFailed("kpi"));
  kpiWorker.on("error", handleError("kpi"));

  // 启动时注册每日定时任务（幂等）
  await scheduleDailyKpiRollup();

  console.log(
    `[worker] listening on queues: "${ANALYSIS_QUEUE_NAME}", "${PROTOTYPE_QUEUE_NAME}", "${KPI_QUEUE_NAME}"`,
  );

  const shutdown = async () => {
    console.log("[worker] shutting down...");
    await analysisWorker.close();
    await prototypeWorker.close();
    await kpiWorker.close();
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
