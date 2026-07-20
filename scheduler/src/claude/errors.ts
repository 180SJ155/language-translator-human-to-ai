import type { ClaudeRunTrace } from "./trace.js";

/**
 * Claude 调用错误的分类体系。
 *
 * stream-json 模式下，所有错误都通过 stdout 的 result 事件报告（is_error: true
 * + result 文本），stderr 几乎永远为空。classifyError 根据结果文本、上游状态
 * 码、看门狗触发记录把错误归入五类之一，agent-loop 据此选择恢复策略。
 */

export type ClaudeErrorCategory =
  | "transient" // 瞬时：429/503/529/overloaded/ETIMEDOUT — 可重试
  | "permanent" // 永久：context overflow / 401 / 403 / agent 不存在 — 不可重试
  | "business" // 业务：JSON 解析失败、输出 schema 不符 — 由上层兜底
  | "watchdog" // 看门狗：idle / wall-clock 超时
  | "unknown";

export interface ClaudeErrorOptions {
  category: ClaudeErrorCategory;
  message: string;
  tracePath?: string;
  runId?: string;
  upstreamStatus?: number;
  upstreamMessage?: string;
  attemptIndex?: number;
  cause?: unknown;
}

export class ClaudeError extends Error {
  readonly category: ClaudeErrorCategory;
  readonly retryable: boolean;
  readonly tracePath?: string;
  readonly runId?: string;
  readonly upstreamStatus?: number;
  readonly upstreamMessage?: string;
  readonly attemptIndex: number;

  /**
   * 重试历史（由 withRetry 填充，每次失败 attempt 一条）。
   * 用于 metrics sink 在最终失败时统计重试次数与错误分布。
   */
  retryHistory: Array<{
    category: ClaudeErrorCategory;
    upstreamStatus?: number;
    at: string;
  }> = [];

  /**
   * 内部 trace 引用（runner 在 reject 前设置，外层 metrics sink 读取）。
   * 不在构造参数中暴露：trace 类型在 errors.ts 之上，避免循环依赖。
   */
  _trace?: unknown;

  constructor(opts: ClaudeErrorOptions) {
    super(opts.message, { cause: opts.cause });
    this.name = "ClaudeError";
    this.category = opts.category;
    this.retryable = opts.category === "transient";
    this.tracePath = opts.tracePath;
    this.runId = opts.runId;
    this.upstreamStatus = opts.upstreamStatus;
    this.upstreamMessage = opts.upstreamMessage;
    this.attemptIndex = opts.attemptIndex ?? 0;
  }
}

/**
 * 已知的瞬时错误信号（大小写不敏感，子串匹配）。
 * 触发后由 retry 层做指数退避重试。
 */
const TRANSIENT_SIGNALS = [
  "rate limit",
  "rate_limit",
  "ratelimit",
  "overloaded",
  "service unavailable",
  "bad gateway",
  "gateway timeout",
  "temporarily unavailable",
  "internal server error",
  "upstream",
  "econnreset",
  "etimedout",
  "esockettimedout",
  "eai_again",
  "socket hang up",
];

/**
 * 已知的永久错误信号。
 * 触发后由 agent-loop 决定是否触发 prompt 瘦身（context overflow）或直接 fail。
 */
const PERMANENT_SIGNALS = [
  "context length",
  "context_length",
  "context window",
  "maximum context",
  "too long",
  "too many tokens",
  "prompt is too long",
  "invalid api key",
  "invalid_api_key",
  "authentication",
  "unauthorized",
  "forbidden",
  "permission denied",
  "agent not found",
  "unknown agent",
];

/** 看门狗信号（来自 runner.ts 自身的超时错误） */
const WATCHDOG_SIGNALS = ["空闲", "墙钟", "idle", "wall-clock", "watchdog"];

/**
 * 把 trace + 退出码 + stderr 归因到具体错误类别。
 *
 * 优先级（从高到低）：
 *  1. 看门狗消息（runner.ts 自己拼的 idle/wall-clock 错误）
 *  2. result.is_error + 上游状态码/文本（最权威）
 *  3. result 文本含业务级信号（JSON 解析失败等）
 *  4. 退出码 1 + 空 stderr + 无 result 事件 → unknown
 *  5. spawn 失败（exitCode null）→ transient（进程级故障）
 *
 * traceFilePath 为可选，传入后会把完整 jsonl 路径附在错误对象上，
 * 让 agent-loop 直接展示给开发者去 `jq select(.type=="result")`。
 */
export function classifyError(params: {
  message: string;
  trace: ClaudeRunTrace;
  exitCode: number | null;
  traceFilePath?: string;
}): ClaudeError {
  const { message, trace, exitCode, traceFilePath } = params;
  const lower = message.toLowerCase();
  const tracePath = traceFilePath ?? trace.runId;

  // 1. 看门狗
  if (WATCHDOG_SIGNALS.some((s) => lower.includes(s.toLowerCase()))) {
    return new ClaudeError({
      category: "watchdog",
      message: formatMessage(message, "", trace, tracePath),
      tracePath,
      runId: trace.runId,
    });
  }

  const result = trace.resultEvent;
  const upstreamText = result?.result ?? "";
  const upstreamLower = upstreamText.toLowerCase();

  // 提取上游状态码（优先 api_error_status 字段，其次从文本里 grep）
  const upstreamStatus =
    result?.apiErrorStatus ?? extractStatus(upstreamText) ?? undefined;

  // 2. result.is_error 为 true，进一步细分
  if (result?.isError) {
    // 2a. 永久错误
    if (
      PERMANENT_SIGNALS.some((s) => upstreamLower.includes(s.toLowerCase())) ||
      (upstreamStatus !== undefined && upstreamStatus >= 400 && upstreamStatus < 500)
    ) {
      return new ClaudeError({
        category: "permanent",
        message: formatMessage(message, upstreamText, trace, tracePath),
        tracePath,
        runId: trace.runId,
        upstreamStatus,
        upstreamMessage: upstreamText.slice(0, 1000),
      });
    }

    // 2b. 瞬时错误（5xx / 429 / overloaded）
    if (
      TRANSIENT_SIGNALS.some((s) => upstreamLower.includes(s.toLowerCase())) ||
      upstreamStatus === 429 ||
      (upstreamStatus !== undefined && upstreamStatus >= 500)
    ) {
      return new ClaudeError({
        category: "transient",
        message: formatMessage(message, upstreamText, trace, tracePath),
        tracePath,
        runId: trace.runId,
        upstreamStatus,
        upstreamMessage: upstreamText.slice(0, 1000),
      });
    }

    // 2c. 其他 is_error 但匹配不到信号 → business（一般是输出 schema 问题）
    return new ClaudeError({
      category: "business",
      message: formatMessage(message, upstreamText, trace, tracePath),
      tracePath,
      runId: trace.runId,
      upstreamStatus,
      upstreamMessage: upstreamText.slice(0, 1000),
    });
  }

  // 3. 进程级故障（spawn 失败 / 被 kill）：exitCode null
  if (exitCode === null || exitCode === undefined) {
    return new ClaudeError({
      category: "transient",
      message: formatMessage(
        `${message}\n[进程级故障：claude 子进程未正常退出，可能是系统重启/OOM]`,
        "",
        trace,
        tracePath,
      ),
      tracePath,
      runId: trace.runId,
    });
  }

  // 4. 退出码非 0 但无 result 事件 — 信息不足，归类为 unknown
  return new ClaudeError({
    category: "unknown",
    message: formatMessage(message, "(stdout 中未捕获到 result 事件)", trace, tracePath),
    tracePath,
    runId: trace.runId,
  });
}

/**
 * 把上游真实错误文本和 trace 路径拼接进错误消息。
 *
 * 这是诊断盲点的核心修复点：之前只暴露 exit code + stderr（且 stderr 为空），
 * 现在把 result.result（真实错误文本）+ 落盘的 trace 路径都带出来。
 */
function formatMessage(
  base: string,
  upstreamText: string,
  trace: ClaudeRunTrace,
  tracePath: string,
): string {
  const parts = [base];

  const trimmed = upstreamText.trim();
  if (trimmed) {
    parts.push(`上游错误: ${trimmed.slice(0, 1000)}`);
  }

  if (trace.apiRetries.length > 0) {
    const last = trace.apiRetries[trace.apiRetries.length - 1];
    parts.push(
      `API 重试历史: 共 ${trace.apiRetries.length} 次，最近一次 status=${last.errorStatus ?? "?"} attempt=${last.attempt}/${last.maxRetries}`,
    );
  }

  parts.push(`trace: ${tracePath}`);
  return parts.join("\n");
}

function extractStatus(text: string): number | undefined {
  // 匹配 "HTTP 429" / "status 503" / "error 500" / "(429)" 等
  const match = text.match(/(?:HTTP|status|error|status_code)?\s?\(?(4\d{2}|5\d{2})\)?/i);
  if (!match) return undefined;
  const code = Number(match[1]);
  return Number.isFinite(code) ? code : undefined;
}

/**
 * 兼容判断：现有调用方（agent-loop）仍用 `err instanceof Error`。
 */
export function isClaudeError(err: unknown): err is ClaudeError {
  return err instanceof ClaudeError;
}
