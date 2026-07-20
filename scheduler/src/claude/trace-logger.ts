import fs from "fs";
import path from "path";
import { config } from "../config.js";
import type { ClaudeRunTrace } from "./trace.js";

/**
 * Trace 落盘：把每次 claude 调用的事件流写成 JSONL，便于事后取证。
 *
 * 目录布局：
 *   <traceDir>/jobs/<jobId|orphan>/<agent>-<iter|runIdShort>.jsonl
 *   <traceDir>/jobs/<jobId|orphan>/summary.json（最后一次调用的摘要）
 *
 * 失败时 agent-loop 把 trace 文件路径附加到 errorMessage，开发者可直接
 * `jq 'select(.type=="result")' <file>` 看真实根因。
 *
 * 安全：写入前对敏感字段脱敏（API key、PAT、Authorization 头）。
 * 防御性：单文件超过 maxFileMb 后停止写入，避免恶意 prompt 炸磁盘。
 */

const SENSITIVE_PATTERNS: Array<{ re: RegExp; replacement: string }> = [
  // Bearer tokens / Authorization headers
  { re: /(Authorization\s*[:=]\s*"?Bearer\s+)[A-Za-z0-9._\-]+/gi, replacement: "$1[REDACTED]" },
  // Claude API keys (sk-ant-... or sk-...)
  { re: /\bsk-(?:ant-)?[A-Za-z0-9_\-]{10,}/g, replacement: "sk-[REDACTED]" },
  // WIT PAT (wit_pat_...)
  { re: /\bwit_pat_[A-Za-z0-9]{10,}/g, replacement: "wit_pat_[REDACTED]" },
  // Generic api_key=XXX
  { re: /(\bapi[_-]?key\s*[:=]\s*"?)[A-Za-z0-9_\-]{8,}/gi, replacement: "$1[REDACTED]" },
  // Generic token=XXX (但保留 keyword "token" 字面)
  { re: /(\btoken\s*[:=]\s*"?)[A-Za-z0-9_\-]{16,}/gi, replacement: "$1[REDACTED]" },
];

export interface TraceLoggerOptions {
  jobId?: string;
  agent: string;
  iteration?: number;
}

export class TraceLogger {
  readonly filePath: string;
  private readonly redactBuffer: boolean;
  private readonly maxBytes: number;
  private writtenBytes = 0;
  private closed = false;
  private disabled = false;

  constructor(opts: TraceLoggerOptions) {
    this.redactBuffer = true; // 总是脱敏，无开关（安全优先）
    this.maxBytes = config.trace.maxFileMb * 1024 * 1024;

    const root = resolveTraceRoot();
    const jobDir = path.join(root, "jobs", opts.jobId ?? "_orphan");
    fs.mkdirSync(jobDir, { recursive: true });

    const iterSuffix = opts.iteration != null
      ? String(opts.iteration).padStart(2, "0")
      : "single";
    const baseName = `${opts.agent}-${iterSuffix}`;
    this.filePath = path.join(jobDir, `${baseName}.jsonl`);
  }

  /**
   * 把任意 stream-json 事件追加到 jsonl。对象会先脱敏再序列化。
   * 文件超限或写入失败时切换到 disabled，后续 append 静默 no-op。
   */
  append(evt: unknown): void {
    if (this.closed || this.disabled || !config.trace.enabled) return;
    if (this.writtenBytes >= this.maxBytes) {
      this.warnOverflow();
      return;
    }
    try {
      const safe = this.redactBuffer ? redact(evt) : evt;
      const line = JSON.stringify(safe) + "\n";
      fs.appendFileSync(this.filePath, line, { encoding: "utf8" });
      this.writtenBytes += Buffer.byteLength(line, "utf8");
    } catch (err) {
      // 写入失败不能影响主流程，只打 warning 并禁用后续写入
      console.warn(
        `[trace] 写入失败，禁用本次 trace 日志: ${err instanceof Error ? err.message : err}`,
      );
      this.disabled = true;
    }
  }

  /**
   * 写入 trace summary（每次调用结束时调用一次）。
   * summary.json 是单文件，会被同 job 的下一次调用覆盖；如需历史用 jsonl。
   */
  writeSummary(trace: ClaudeRunTrace): void {
    if (this.closed || !config.trace.enabled) return;
    try {
      const summaryPath = path.join(path.dirname(this.filePath), "summary.json");
      const payload = config.trace.rawOutput ? trace : summarize(trace);
      fs.writeFileSync(summaryPath, JSON.stringify(payload, null, 2), "utf8");
    } catch (err) {
      console.warn(
        `[trace] summary 写入失败: ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  close(): void {
    this.closed = true;
  }

  private overflowWarned = false;
  private warnOverflow(): void {
    if (this.overflowWarned) return;
    this.overflowWarned = true;
    console.warn(
      `[trace] 文件 ${this.filePath} 已达 ${config.trace.maxFileMb}MB 上限，后续事件不再写入`,
    );
  }
}

/**
 * 把 trace 压缩成更小的摘要（默认路径，rawOutput=false 时用）。
 * 保留所有诊断必需字段，只去掉大块文本。
 */
function summarize(trace: ClaudeRunTrace): Record<string, unknown> {
  return {
    runId: trace.runId,
    jobId: trace.jobId,
    taskId: trace.taskId,
    agent: trace.agent,
    cwd: trace.cwd,
    iteration: trace.iteration,
    args: trace.args,
    startedAt: trace.startedAt,
    endedAt: trace.endedAt,
    exitCode: trace.exitCode,
    durationMs: trace.durationMs,
    totalEvents: trace.totalEvents,
    apiRetries: trace.apiRetries,
    toolCalls: trace.toolCalls,
    streamErrors: trace.streamErrors,
    heartbeats: trace.heartbeats,
    resultEvent: trace.resultEvent && {
      isError: trace.resultEvent.isError,
      subtype: trace.resultEvent.subtype,
      apiErrorStatus: trace.resultEvent.apiErrorStatus,
      resultPreview: trace.resultEvent.result.slice(0, 2000),
    },
    stderrPreview: trace.stderr.slice(0, 2000),
    tokensIn: trace.tokensIn,
    tokensOut: trace.tokensOut,
    cacheReadTokens: trace.cacheReadTokens,
    cacheCreationTokens: trace.cacheCreationTokens,
    costUsd: trace.costUsd,
    numTurns: trace.numTurns,
    assistantTextChunks: trace.assistantTextChunks.length,
  };
}

/**
 * 递归遍历对象，对字符串字段应用脱敏正则。
 * 跳过超大字符串（>100KB）的扫描以避免性能问题。
 */
function redact(input: unknown): unknown {
  if (typeof input === "string") {
    return redactString(input);
  }
  if (Array.isArray(input)) {
    return input.map(redact);
  }
  if (input && typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = redact(v);
    }
    return out;
  }
  return input;
}

function redactString(s: string): string {
  if (s.length > 100_000) {
    // 跳过过大字符串，避免正则性能问题；保留但截断
    return s.slice(0, 100_000) + "...[TRUNCATED]";
  }
  let out = s;
  for (const { re, replacement } of SENSITIVE_PATTERNS) {
    out = out.replace(re, replacement);
  }
  return out;
}

function resolveTraceRoot(): string {
  const dir = config.trace.dir;
  if (path.isAbsolute(dir)) return dir;
  // 相对路径基于 scheduler 项目根（src 的上一级）
  const projectRoot = path.resolve(import.meta.dirname, "..", "..");
  return path.join(projectRoot, dir);
}
