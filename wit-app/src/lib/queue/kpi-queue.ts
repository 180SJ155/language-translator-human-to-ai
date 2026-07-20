import {Queue} from "bullmq";
import {getRedisConnection} from "./redis";

export const KPI_QUEUE_NAME = "kpi-rollup";

export interface KpiJobData {
  date?: string; // 不传默认昨天
}

export const kpiQueue = new Queue<KpiJobData>(KPI_QUEUE_NAME, {
  connection: getRedisConnection(),
  defaultJobOptions: {
    attempts: 3,
    backoff: {type: "exponential", delay: 10_000},
    removeOnComplete: {age: 7 * 86400, count: 100},
    removeOnFail: {age: 30 * 86400, count: 100},
  },
});

/**
 * 进程启动时调用一次：注册每日凌晨 02:17（UTC）触发的 repeatable job。
 * 多进程 / 多副本注册同一 name 时 BullMQ 会去重。
 */
export async function scheduleDailyKpiRollup(): Promise<void> {
  await kpiQueue.add(
    "daily-rollup",
    {},
    {
      repeat: {pattern: "17 2 * * *"},
      jobId: "kpi-daily-rollup",
    },
  );
}
