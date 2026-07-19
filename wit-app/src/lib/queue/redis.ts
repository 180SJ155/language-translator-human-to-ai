import {Redis, type RedisOptions} from "ioredis";

/**
 * Redis 连接配置。
 *
 * 通过 REDIS_URL 环境变量指定连接串，默认回退到本地 redis://127.0.0.1:6379。
 * BullMQ 要求 `maxRetriesPerRequest: null`，否则阻塞式命令（如 worker 的
 * BRPOPLPUSH）会因为默认重试上限而报错。
 */
export const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";

export const redisConnectionOptions: RedisOptions = {
  maxRetriesPerRequest: null,
};

let sharedConnection: Redis | null = null;

/**
 * 用于生产者（Queue）的共享连接。lazyConnect 避免在构建阶段被 import 时立即
 * 尝试连接 Redis，真正需要时（首次入队）才建立连接。
 */
export function getRedisConnection(): Redis {
  if (!sharedConnection) {
    sharedConnection = new Redis(REDIS_URL, {
      ...redisConnectionOptions,
      lazyConnect: true,
    });
  }
  return sharedConnection;
}

/**
 * 为消费者（Worker）创建独立的阻塞连接。Worker 需要一个专属连接来执行阻塞命令，
 * 因此不与生产者共享。
 */
export function createRedisConnection(): Redis {
  return new Redis(REDIS_URL, redisConnectionOptions);
}
