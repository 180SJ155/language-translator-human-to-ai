import crypto from "crypto";

/**
 * 每次claude调用的完整事件流画像。
 *
 * stream-json 模式下，所有错误（API 限流、上下文超限、上游 5xx、JSON 解析失败）
 * 都通过 stdout 的 JSON 事件报告，stderr 几乎永远为空。EventCollector 把这些
 * 事件按类别归集，失败时 classifyError 能从 trace 中还原真实根因。
 */

export interface ApiRetryEvent {
  attempt: number;
  maxRetries: number;
  errorStatus?: number;
  error?: string;
  at: string;
}

export interface ToolCallEvent {
  name: string;
  /** 输入参数的 SHA-256 摘要前 12 位（避免落盘敏感参数） */
  inputDigest: string;
  /** 输入摘要：常用定位字段（file_path/pattern/path/command）截断 120 字符 */
  inputPreview: string;
  at: string;
}

export interface ResultEvent {
  isError: boolean;
  subtype: string;
  result: string;
  /** 上游 API 错误的 HTTP 状态码（若 result 事件携带） */
  apiErrorStatus?: number | null;
}

export interface StreamErrorEvent {
  code: string;
  message: string;
  at: string;
}

export interface HeartbeatRecord {
  elapsedMin: number;
  idleSec: number;
  events: number;
  at: string;
}

export interface ClaudeRunTrace {
  runId: string;
  jobId?: string;
  taskId?: string;
  agent: string;
  cwd: string;
  iteration?: number;
  args: string[];
  startedAt: string;
  endedAt?: string;
  exitCode?: number | null;
  stderr: string;

  apiRetries: ApiRetryEvent[];
  toolCalls: ToolCallEvent[];
  assistantTextChunks: string[];
  resultEvent?: ResultEvent;
  streamErrors: StreamErrorEvent[];
  heartbeats: HeartbeatRecord[];

  // 派生指标（从 result 事件提取）
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
  numTurns: number;
  durationMs?: number;

  // 观测统计
  totalEvents: number;
}

export function newTrace(params: {
  agent: string;
  cwd: string;
  args: string[];
  jobId?: string;
  taskId?: string;
  iteration?: number;
}): ClaudeRunTrace {
  return {
    runId: crypto.randomUUID(),
    jobId: params.jobId,
    taskId: params.taskId,
    agent: params.agent,
    cwd: params.cwd,
    iteration: params.iteration,
    args: params.args,
    startedAt: new Date().toISOString(),
    apiRetries: [],
    toolCalls: [],
    assistantTextChunks: [],
    streamErrors: [],
    heartbeats: [],
    stderr: "",
    tokensIn: 0,
    tokensOut: 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    costUsd: 0,
    numTurns: 0,
    totalEvents: 0,
  };
}

/**
 * EventCollector — 封装 stream-json 事件归集逻辑。
 *
 * 调用方每读出一行 stdout JSON 就调 ingest(evt)；collector 内部按事件 type
 * 分流到对应归集数组。所有 setter 都对异常输入容错（unknown schema 时静默
 * 跳过），避免 claude CLI 升级改 schema 时把 scheduler 主流程带崩。
 */
export class EventCollector {
  readonly trace: ClaudeRunTrace;
  private readonly startTime = Date.now();

  constructor(trace: ClaudeRunTrace) {
    this.trace = trace;
  }

  ingest(evt: unknown): void {
    this.trace.totalEvents++;
    if (!evt || typeof evt !== "object") return;
    const e = evt as Record<string, any>;

    switch (e.type) {
      case "system":
        this.onSystem(e);
        break;
      case "assistant":
        this.onAssistant(e);
        break;
      case "result":
        this.onResult(e);
        break;
      case "error":
        this.onStreamError(e);
        break;
      default:
        // 未知事件类型：保留计数，不归集（trace.totalEvents 已 +1）
        break;
    }
  }

  appendStderr(chunk: string): void {
    this.trace.stderr += chunk;
  }

  recordHeartbeat(elapsedMin: number, idleSec: number): void {
    this.trace.heartbeats.push({
      elapsedMin,
      idleSec,
      events: this.trace.totalEvents,
      at: new Date().toISOString(),
    });
  }

  finalize(exitCode: number | null): ClaudeRunTrace {
    const t = this.trace;
    t.endedAt = new Date().toISOString();
    t.exitCode = exitCode;
    t.durationMs = Date.now() - this.startTime;
    return t;
  }

  private onSystem(e: Record<string, any>): void {
    if (e.subtype === "api_retry") {
      this.trace.apiRetries.push({
        attempt: Number(e.attempt ?? 0),
        maxRetries: Number(e.max_retries ?? 0),
        errorStatus: e.error_status != null ? Number(e.error_status) : undefined,
        error: typeof e.error === "string" ? e.error.slice(0, 500) : undefined,
        at: new Date().toISOString(),
      });
    }
  }

  private onAssistant(e: Record<string, any>): void {
    const content = e.message?.content;
    if (!Array.isArray(content)) return;
    for (const block of content) {
      if (!block || typeof block !== "object") continue;
      if (block.type === "tool_use" && typeof block.name === "string") {
        const preview = extractToolPreview(block.input);
        this.trace.toolCalls.push({
          name: block.name,
          inputDigest: sha256Short(block.input),
          inputPreview: preview,
          at: new Date().toISOString(),
        });
      } else if (block.type === "text" && typeof block.text === "string") {
        // 截断每段 2k，避免长输出炸磁盘
        this.trace.assistantTextChunks.push(block.text.slice(0, 2000));
      }
    }
  }

  private onResult(e: Record<string, any>): void {
    const usage = e.usage ?? {};
    this.trace.tokensIn = Number(usage.input_tokens ?? this.trace.tokensIn);
    this.trace.tokensOut = Number(usage.output_tokens ?? this.trace.tokensOut);
    this.trace.cacheReadTokens = Number(
      usage.cache_read_input_tokens ?? this.trace.cacheReadTokens,
    );
    this.trace.cacheCreationTokens = Number(
      usage.cache_creation_input_tokens ?? this.trace.cacheCreationTokens,
    );
    this.trace.costUsd = Number(e.total_cost_usd ?? this.trace.costUsd);
    this.trace.numTurns = Number(e.num_turns ?? this.trace.numTurns);

    this.trace.resultEvent = {
      isError: Boolean(e.is_error),
      subtype: typeof e.subtype === "string" ? e.subtype : "unknown",
      result: typeof e.result === "string" ? e.result : JSON.stringify(e.result ?? ""),
      apiErrorStatus:
        e.api_error_status != null ? Number(e.api_error_status) : null,
    };
  }

  private onStreamError(e: Record<string, any>): void {
    this.trace.streamErrors.push({
      code: typeof e.code === "string" ? e.code : "unknown",
      message: typeof e.message === "string" ? e.message : JSON.stringify(e),
      at: new Date().toISOString(),
    });
  }
}

function extractToolPreview(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const obj = input as Record<string, unknown>;
  const candidate =
    obj.file_path ?? obj.pattern ?? obj.path ?? obj.command ?? obj.url ?? "";
  return typeof candidate === "string" ? candidate.slice(0, 120) : "";
}

function sha256Short(input: unknown): string {
  if (input == null) return "";
  try {
    return crypto
      .createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex")
      .slice(0, 12);
  } catch {
    return "";
  }
}
