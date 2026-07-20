import { ClaudeError } from "./errors.js";

/**
 * 指数退避重试层。
 *
 * 设计原则：
 * - 仅对 transient 错误重试（API 过载 / 5xx / 网络抖动 / 进程级故障）
 *   — permanent/business/watchdog 直接抛出（重试无意义，反而烧 token）
 * - unknown 给一次重试机会（可能是子进程冷启动的瞬时问题）
 * - 重试在 runner 层做，不消耗 agent-loop 的 iteration 预算
 * - 退避时序：10s → 30s → 90s（带 ±20% jitter 避免雷鸣群）
 *
 * 配置通过 RetryPolicy 传入，可被环境变量覆盖。
 */

export interface RetryPolicy {
  /** 最大尝试次数（含首次，所以 3 = 1 次首跑 + 2 次重试） */
  maxAttempts: number;
  /** 基础退避（毫秒），实际退避 = base * factor^(attempt-1) */
  baseDelayMs: number;
  /** 退避因子（指数底） */
  factor: number;
  /** 单次退避上限（毫秒） */
  maxDelayMs: number;
  /** jitter 比例，0.2 = ±20% */
  jitter: number;
  /** 哪些 category 允许重试 */
  retryableCategories: Array<
    "transient" | "permanent" | "business" | "watchdog" | "unknown"
  >;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 10_000,
  factor: 3,
  maxDelayMs: 120_000,
  jitter: 0.2,
  retryableCategories: ["transient", "unknown"],
};

export interface RetryAttempt {
  index: number;          // 0-based
  error?: ClaudeError;    // 失败时的错误对象
  backoffMs?: number;     // 下一次重试前的等待时间
  at: string;
}

export interface RetryOutcome<T> {
  result: T;
  attempts: RetryAttempt[];
  totalDurationMs: number;
}

/**
 * 计算第 attempt 次（1-based）失败后的退避时间。
 * 公式：min(maxDelay, base * factor^(attempt-1)) * (1 ± jitter)
 */
export function computeBackoff(policy: RetryPolicy, attempt: number): number {
  const raw = policy.baseDelayMs * Math.pow(policy.factor, attempt - 1);
  const capped = Math.min(raw, policy.maxDelayMs);
  const jitterRange = capped * policy.jitter;
  const jitterOffset = (Math.random() * 2 - 1) * jitterRange;
  return Math.max(0, Math.round(capped + jitterOffset));
}

/**
 * 判断错误是否可重试。
 * - ClaudeError：按 category 命中 retryableCategories
 * - 普通 Error：保守起见返回 false（让上层抛出，避免对未知错误盲目重试）
 */
export function isRetryable(err: unknown, policy: RetryPolicy): boolean {
  if (!(err instanceof ClaudeError)) return false;
  return policy.retryableCategories.includes(err.category);
}

/**
 * 带指数退避的重试执行器。
 *
 * 每次失败后：
 *  - 不可重试 → 立即抛出
 *  - 已是最后一次 → 抛出最后一次的错误
 *  - 否则 sleep(backoff) 后重试，并把 err.attemptIndex 设为下一次的索引
 *
 * onRetry 回调用于打印日志（不阻塞执行）。
 */
export async function withRetry<T>(
  op: (attempt: number) => Promise<T>,
  policy: RetryPolicy,
  onRetry?: (info: {
    error: ClaudeError;
    nextAttempt: number;
    backoffMs: number;
  }) => void,
): Promise<RetryOutcome<T>> {
  const startTime = Date.now();
  const attempts: RetryAttempt[] = [];

  for (let attempt = 0; attempt < policy.maxAttempts; attempt++) {
    try {
      const result = await op(attempt);
      attempts.push({ index: attempt, at: new Date().toISOString() });
      return {
        result,
        attempts,
        totalDurationMs: Date.now() - startTime,
      };
    } catch (err) {
      if (!(err instanceof ClaudeError)) {
        // 非 ClaudeError：保留原始 throw 语义（spawn 失败等极少见）
        throw err;
      }

      const isLast = attempt >= policy.maxAttempts - 1;
      const retryable = policy.retryableCategories.includes(err.category);

      attempts.push({
        index: attempt,
        error: err,
        at: new Date().toISOString(),
      });

      if (isLast || !retryable) {
        // 把累积的 attempts 信息塞到 error 上，供上层诊断
        throw enrichErrorWithAttempts(err, attempts);
      }

      const backoffMs = computeBackoff(policy, attempt + 1);

      if (onRetry) {
        onRetry({
          error: err,
          nextAttempt: attempt + 1,
          backoffMs,
        });
      }

      await sleep(backoffMs);
    }
  }

  // 理论不可达（for 循环要么 return 要么 throw），但 TS 不够聪明
  throw new Error("withRetry: unreachable");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enrichErrorWithAttempts(
  err: ClaudeError,
  attempts: RetryAttempt[],
): ClaudeError {
  const failedAttempts = attempts.filter((a) => a.error);

  // 把历史 attempts（除当前最后一次）记录到 retryHistory
  err.retryHistory = failedAttempts.slice(0, -1).map((a) => ({
    category: a.error!.category,
    upstreamStatus: a.error!.upstreamStatus,
    at: a.at,
  }));

  if (failedAttempts.length <= 1) return err;

  const original = err.message;
  const summary =
    `（已重试 ${failedAttempts.length - 1} 次仍失败，最终 category=${err.category}）`;
  if (original.includes("已重试")) return err;
  err.message = `${original}\n${summary}`;
  return err;
}

/**
 * 从环境变量解析 RetryPolicy（覆盖默认值）。
 * - CLAUDE_RETRY_MAX_ATTEMPTS（默认 3）
 * - CLAUDE_RETRY_BASE_DELAY_MS（默认 10000）
 * - CLAUDE_RETRY_FACTOR（默认 3）
 * - CLAUDE_RETRY_MAX_DELAY_MS（默认 120000）
 * - CLAUDE_RETRY_DISABLED（"true" 时返回 maxAttempts=1 的策略）
 */
export function policyFromEnv(): RetryPolicy {
  const disabled = process.env.CLAUDE_RETRY_DISABLED === "true";
  if (disabled) {
    return { ...DEFAULT_RETRY_POLICY, maxAttempts: 1 };
  }
  return {
    ...DEFAULT_RETRY_POLICY,
    maxAttempts: parseInt(
      process.env.CLAUDE_RETRY_MAX_ATTEMPTS ?? "",
      10,
    ) || DEFAULT_RETRY_POLICY.maxAttempts,
    baseDelayMs: parseInt(
      process.env.CLAUDE_RETRY_BASE_DELAY_MS ?? "",
      10,
    ) || DEFAULT_RETRY_POLICY.baseDelayMs,
    factor: parseFloat(process.env.CLAUDE_RETRY_FACTOR ?? "") ||
      DEFAULT_RETRY_POLICY.factor,
    maxDelayMs: parseInt(
      process.env.CLAUDE_RETRY_MAX_DELAY_MS ?? "",
      10,
    ) || DEFAULT_RETRY_POLICY.maxDelayMs,
  };
}
