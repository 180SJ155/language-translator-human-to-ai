import postgres from "postgres";
import { config } from "../config.js";
import type { ClaudeRunTrace } from "../claude/trace.js";
import type { ClaudeError, ClaudeErrorCategory } from "../claude/errors.js";
import { registerInvocationOutcome } from "./health.js";

/**
 * Metrics Sink — 把每次 claude 调用的元数据写入 claude_invocation 表。
 *
 * 设计要点：
 * - 失败不阻塞主流程（catch + warn）
 * - 单例 lazy 连接（DATABASE_URL 缺失时直接降级为 no-op）
 * - 不参与事务、不强一致（this is observability, not billing）
 * - 字段脱敏：error_message 截断 4k，避免大文本爆库
 */

let _sql: ReturnType<typeof postgres> | null = null;
let _disabled = false;

function getSql(): ReturnType<typeof postgres> | null {
  if (_disabled) return null;
  if (_sql) return _sql;
  if (!config.db.url) {
    console.warn("[metrics] DATABASE_URL 未配置，claude_invocation 指标不会入库");
    _disabled = true;
    return null;
  }
  try {
    _sql = postgres(config.db.url, {
      max: 3,
      idle_timeout: 30,
      connect_timeout: 5,
      onnotice: () => {}, // 静默 NOTICE
    });
    return _sql;
  } catch (err) {
    console.warn(
      `[metrics] postgres 连接失败，指标入库禁用: ${err instanceof Error ? err.message : err}`,
    );
    _disabled = true;
    return null;
  }
}

export type InvocationStatus =
  | "success"
  | "transient" // transient 错误但已重试成功（少见）
  | "permanent"
  | "business"
  | "watchdog"
  | "unknown"
  | "recovered"; // 重试后成功

export interface InvocationRecord {
  runId: string;
  jobId?: string;
  taskId?: string;
  agent: string;
  iteration?: number;
  startedAt: Date;
  endedAt?: Date;
  durationMs?: number;
  exitCode?: number | null;
  status: InvocationStatus;
  errorCategory?: ClaudeErrorCategory;
  errorMessage?: string;
  upstreamStatus?: number;
  upstreamMessage?: string;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
  numTurns: number;
  totalEvents: number;
  retryAttempts: number;
  tracePath?: string;
}

/**
 * 把 trace + 重试信息 + 最终结果/错误组装成 InvocationRecord。
 */
export function buildRecord(params: {
  trace: ClaudeRunTrace;
  /** 总尝试次数（含首次），用于推断重试次数和 recovered 状态 */
  attemptCount: number;
  error?: ClaudeError | null;
  traceFilePath?: string;
}): InvocationRecord {
  const { trace, attemptCount, error, traceFilePath } = params;

  const recovered = attemptCount > 1 && !error;
  const retryAttempts = Math.max(0, attemptCount - 1);

  let status: InvocationStatus;
  if (error) {
    status = error.category as InvocationStatus;
  } else if (recovered) {
    status = "recovered";
  } else {
    status = "success";
  }

  return {
    runId: trace.runId,
    jobId: trace.jobId,
    taskId: trace.taskId,
    agent: trace.agent,
    iteration: trace.iteration,
    startedAt: new Date(trace.startedAt),
    endedAt: trace.endedAt ? new Date(trace.endedAt) : undefined,
    durationMs: trace.durationMs,
    exitCode: trace.exitCode,
    status,
    errorCategory: error?.category,
    errorMessage: error?.upstreamMessage?.slice(0, 4000) ?? error?.message?.slice(0, 4000),
    upstreamStatus: error?.upstreamStatus ?? trace.resultEvent?.apiErrorStatus ?? undefined,
    upstreamMessage: error?.upstreamMessage?.slice(0, 4000),
    tokensIn: trace.tokensIn,
    tokensOut: trace.tokensOut,
    cacheReadTokens: trace.cacheReadTokens,
    cacheCreationTokens: trace.cacheCreationTokens,
    costUsd: trace.costUsd,
    numTurns: trace.numTurns,
    totalEvents: trace.totalEvents,
    retryAttempts,
    tracePath: traceFilePath,
  };
}

/**
 * 把 InvocationRecord 写入 claude_invocation 表。
 * 失败时静默吞掉，只打 warning。
 *
 * 同步副作用：无论入库是否成功，都会调用 registerInvocationOutcome
 * 更新进程内上游健康窗口（cron 派发门控依赖此窗口）。
 */
export async function recordInvocation(rec: InvocationRecord): Promise<void> {
  // 先更新健康窗口（即使 DB 写入失败，也不能让健康窗口漏掉这次结果）
  registerInvocationOutcome(
    rec.status === "success" || rec.status === "recovered",
    rec.status,
  );

  if (!config.metrics.enabled) return;
  const sql = getSql();
  if (!sql) return;

  try {
    await sql`
      INSERT INTO claude_invocation (
        run_id, job_id, task_id, agent, iteration,
        started_at, ended_at, duration_ms, exit_code,
        status, error_category, error_message,
        upstream_status, upstream_message,
        tokens_in, tokens_out, cache_read_tokens, cache_creation_tokens,
        cost_usd, num_turns, total_events, retry_attempts, trace_path
      ) VALUES (
        ${rec.runId},
        ${rec.jobId ?? null},
        ${rec.taskId ?? null},
        ${rec.agent},
        ${rec.iteration ?? null},
        ${rec.startedAt},
        ${rec.endedAt ?? null},
        ${rec.durationMs ?? null},
        ${rec.exitCode ?? null},
        ${rec.status},
        ${rec.errorCategory ?? null},
        ${rec.errorMessage ?? null},
        ${rec.upstreamStatus ?? null},
        ${rec.upstreamMessage ?? null},
        ${rec.tokensIn},
        ${rec.tokensOut},
        ${rec.cacheReadTokens},
        ${rec.cacheCreationTokens},
        ${rec.costUsd},
        ${rec.numTurns},
        ${rec.totalEvents},
        ${rec.retryAttempts},
        ${rec.tracePath ?? null}
      )
      ON CONFLICT (run_id) DO NOTHING
    `;
  } catch (err) {
    console.warn(
      `[metrics] claude_invocation 写入失败（忽略）: ${err instanceof Error ? err.message : err}`,
    );
  }
}

/**
 * 优雅关闭：关闭数据库连接池。
 * 在 scheduler 退出时调用。
 */
export async function closeMetrics(): Promise<void> {
  if (_sql) {
    try {
      await _sql.end({ timeout: 5 });
    } catch {
      // ignore
    }
    _sql = null;
  }
}

/** 仅用于测试：强制重置内部状态 */
export function _resetForTest(): void {
  _sql = null;
  _disabled = false;
}
