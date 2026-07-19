import {Queue} from "bullmq";
import {getRedisConnection} from "./redis";

export const ANALYSIS_QUEUE_NAME = "analysis";

/** 入队时携带的任务数据。 */
export interface AnalysisJobData {
  requirementId: string;
}

/**
 * 需求 AI 分析队列。长耗时的 AI 调用被投递到此队列，由独立的 worker 消费，
 * 避免阻塞 HTTP 请求。
 */
export const analysisQueue = new Queue<AnalysisJobData>(ANALYSIS_QUEUE_NAME, {
  connection: getRedisConnection(),
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: {age: 3600, count: 500},
    removeOnFail: {age: 24 * 3600, count: 500},
  },
});
