import {Queue} from "bullmq";
import {getRedisConnection} from "./redis";

export const PROTOTYPE_QUEUE_NAME = "prototype";

export type PrototypeFramework = "html" | "react-standalone";

/** 入队时携带的任务数据。 */
export interface PrototypeJobData {
  prototypeId: string;
}

/**
 * 原型生成队列。worker 内调 getTextClient().chat()（非流式），等完整 source 写库。
 * 失败写入 prototypes.error，调用方轮询 status 即可。
 */
export const prototypeQueue = new Queue<PrototypeJobData>(PROTOTYPE_QUEUE_NAME, {
  connection: getRedisConnection(),
  defaultJobOptions: {
    attempts: 1,
    removeOnComplete: {age: 3600, count: 500},
    removeOnFail: {age: 24 * 3600, count: 500},
  },
});
