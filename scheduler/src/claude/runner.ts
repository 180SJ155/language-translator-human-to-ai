import { spawn, type ChildProcess } from "child_process";
import readline from "readline";
import { config } from "../config.js";
import { EventCollector, newTrace, type ClaudeRunTrace } from "./trace.js";
import { classifyError, ClaudeError } from "./errors.js";
import { TraceLogger } from "./trace-logger.js";
import { withRetry, policyFromEnv } from "./retry.js";
import { buildRecord, recordInvocation } from "../metrics/sink.js";

// Track all spawned claude children so we can kill them on process exit,
// preventing orphaned claude.exe processes when the scheduler is terminated.
const spawnedChildren = new Set<ChildProcess>();

function killChild(child: ChildProcess): void {
  try {
    if (!child.killed) {
      // tree-kill semantics: kill the whole process group. On Windows,
      // child.kill() only terminates the direct node wrapper, not the
      // underlying claude/node process, so use taskkill /T /F.
      if (process.platform === "win32" && child.pid) {
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          shell: true,
        });
      } else {
        child.kill("SIGKILL");
      }
    }
  } catch {
    // ignore — best-effort cleanup
  }
}

function cleanupAllChildren(): void {
  for (const child of spawnedChildren) {
    killChild(child);
  }
  spawnedChildren.clear();
}

// Register exit handlers ONCE so terminating the scheduler (SIGINT/SIGTERM or
// normal exit) kills any in-flight claude subprocesses instead of orphaning them.
let exitHandlersRegistered = false;
function registerExitHandlers(): void {
  if (exitHandlersRegistered) return;
  exitHandlersRegistered = true;
  process.on("SIGINT", () => {
    cleanupAllChildren();
    process.exit(130);
  });
  process.on("SIGTERM", () => {
    cleanupAllChildren();
    process.exit(143);
  });
  process.on("exit", () => {
    cleanupAllChildren();
  });
}

// planner/reviewer are short "thinking" agents; everything else (developer and
// the role-specialized variants frontend/backend/dba/test) is an implementation
// agent that edits code and needs the longer turn/wall-clock budget.
function isImplementationAgent(agent: string): boolean {
  return agent !== "planner" && agent !== "reviewer";
}

// Format a stream-json event into human-readable console lines, so you can
// watch the agent read files / hit retries / produce text in real time —
// instead of staring at a silent buffer for minutes wondering if it's stuck.
function handleStreamEvent(agent: string, evt: any, seen: { count: number }): void {
  seen.count++;
  switch (evt?.type) {
    case "system": {
      if (evt.subtype === "api_retry") {
        console.warn(
          `  [${agent}] ⚠️ 模型后端过载(${evt.error_status ?? "?"} ${evt.error ?? ""})，第 ${evt.attempt}/${evt.max_retries} 次重试...`,
        );
      }
      break;
    }
    case "assistant": {
      for (const block of evt.message?.content ?? []) {
        if (block.type === "tool_use") {
          const detail =
            block.input?.file_path ?? block.input?.pattern ??
            block.input?.path ?? block.input?.command ?? "";
          console.log(
            `  [${agent}] 🔧 ${block.name}${detail ? `: ${String(detail).slice(0, 120)}` : ""}`,
          );
        } else if (block.type === "text" && block.text) {
          console.log(`  [${agent}] 💬 ${block.text.slice(0, 300)}`);
        }
      }
      break;
    }
    default:
      break;
  }
}

export interface SpawnClaudeOptions {
  /** 关联的 scheduler job id（写入 trace 目录名，便于按 job 取证） */
  jobId?: string;
  /** 关联的 WIT task id（写入 trace，便于跨表查询） */
  taskId?: string;
  /** 循环迭代号（写入 trace 文件名 <agent>-<iter>.jsonl） */
  iteration?: number;
}

/**
 * Spawn a Claude Code CLI agent, pipe the prompt via stdin, and stream back
 * the final assistant text. Keeps idle + wall-clock watchdogs and guarantees
 * the child is killed & de-registered on any exit path.
 *
 * 失败时抛出 ClaudeError（带 category/tracePath/上游错误文本），而不是
 * 裸 Error。agent-loop 据此分类处理（重试/瘦身/fail）。
 *
 * 这是单次执行（不含重试）。外部入口 spawnClaude 通过 withRetry 包装：
 * transient/unknown 类错误自动指数退避重试，不消耗 agent-loop 的 iteration 预算。
 *
 * 返回 OnceResult（含 result 字符串、完整 trace、trace 文件路径），便于
 * 外层 spawnClaude 把 trace 写入 metrics 表。
 */
export interface OnceResult {
  result: string;
  trace: ClaudeRunTrace;
  traceFilePath: string;
}

async function spawnClaudeOnce(
  agent: string,
  prompt: string,
  cwd: string,
  options: SpawnClaudeOptions = {},
): Promise<OnceResult> {
  // Strategy: shell:true is required on Windows for .cmd files (npm global CLIs).
  // To avoid shell mangling long prompts, we do NOT pass the prompt as a CLI arg.
  // Instead we omit -p and pipe the prompt via stdin; claude --print reads stdin
  // when no -p is supplied.
  //
  // --output-format stream-json + --verbose: emit newline-delimited JSON events
  // as the agent works (tool calls, API retries, partial text). Without this,
  // claude buffers everything until the end and looks "stuck" while it's really
  // reading code or retrying an overloaded backend.
  //
  // --dangerously-skip-permissions: required for headless non-interactive execution.
  registerExitHandlers();

  const implementationAgent = isImplementationAgent(agent);
  const maxTurns = implementationAgent
    ? config.claude.developerMaxTurns
    : config.claude.maxTurns;

  const args = [
    "--agent", agent,
    "--print",
    "--output-format", "stream-json",
    "--verbose",
    "--max-turns", String(maxTurns),
    ...(config.claude.skipPermissions ? ["--dangerously-skip-permissions"] : []),
  ];

  console.log(`[claude] Spawning: ${agent} (cwd: ${cwd})`);

  const idleTimeoutMs = config.claude.idleTimeoutMin * 60_000;
  const maxTimeoutMs =
    (implementationAgent
      ? config.claude.developerMaxTimeoutMin
      : config.claude.maxTimeoutMin) * 60_000;

  // Trace collector + logger：事件归集用于错误分类与事后取证
  const trace: ClaudeRunTrace = newTrace({
    agent,
    cwd,
    args,
    jobId: options.jobId,
    taskId: options.taskId,
    iteration: options.iteration,
  });
  const collector = new EventCollector(trace);
  const traceLogger = new TraceLogger({
    jobId: options.jobId,
    agent,
    iteration: options.iteration,
  });

  return new Promise((resolve, reject) => {
    const child = spawn(config.claude.command, args, {
      cwd,
      env: { ...process.env },
      stdio: ["pipe", "pipe", "pipe"],
      shell: true, // required for .cmd files on Windows
    });

    spawnedChildren.add(child);
    const startTime = Date.now();
    let lastActivity = Date.now();
    let fallbackText = ""; // accumulated assistant text, used if no result event
    let settled = false;
    const seen = { count: 0 };

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearInterval(idleTimer);
      clearInterval(maxTimer);
      clearInterval(heartbeatTimer);
      spawnedChildren.delete(child);
      fn();
    };

    // Heartbeat: log periodically so you can tell "slow" from "stuck".
    const heartbeatTimer = setInterval(() => {
      const elapsedMin = Math.round((Date.now() - startTime) / 60_000);
      const idleSec = Math.round((Date.now() - lastActivity) / 1000);
      console.log(`[claude] ${agent} 运行中: 已 ${elapsedMin} 分钟, 距上次活动 ${idleSec} 秒, 已收到 ${seen.count} 个事件`);
      collector.recordHeartbeat(elapsedMin, idleSec);
      traceLogger.append({
        type: "heartbeat",
        elapsedMin,
        idleSec,
        events: seen.count,
        at: new Date().toISOString(),
      });
    }, 120_000);

    // Idle watchdog: kill if no stream events for idleTimeoutMs.
    const idleTimer = setInterval(() => {
      if (Date.now() - lastActivity >= idleTimeoutMs) {
        const idleMin = Math.round((Date.now() - lastActivity) / 60_000);
        console.error(`[claude] ${agent} 空闲 ${idleMin} 分钟无输出，判定卡死，终止子进程`);
        killChild(child);
        // watchdog 触发：先 finalize trace 落盘，再构造错误（让分类器识别为 watchdog）
        const finalTrace = collector.finalize(null);
        traceLogger.writeSummary(finalTrace);
        traceLogger.close();
        const watchdogMsg =
          `${agent} 子进程空闲超过 ${config.claude.idleTimeoutMin} 分钟无输出` +
          `（疑似执行了阻塞型调用，如 dev server / watch）`;
        const err = classifyError({
          message: watchdogMsg,
          trace: finalTrace,
          exitCode: null,
          traceFilePath: traceLogger.filePath,
        });
        err._trace = finalTrace;
        finish(() => reject(err));
      }
    }, 10_000);

    // Wall-clock backstop: kill if total runtime exceeds maxTimeoutMs.
    const maxTimer = setInterval(() => {
      if (Date.now() - startTime >= maxTimeoutMs) {
        const runMin = Math.round((Date.now() - startTime) / 60_000);
        console.error(`[claude] ${agent} 运行 ${runMin} 分钟达到墙钟上限，终止子进程`);
        killChild(child);
        const finalTrace = collector.finalize(null);
        traceLogger.writeSummary(finalTrace);
        traceLogger.close();
        const capMin = implementationAgent
          ? config.claude.developerMaxTimeoutMin
          : config.claude.maxTimeoutMin;
        const wallClockMsg = `${agent} 子进程运行超过 ${capMin} 分钟墙钟上限`;
        const err = classifyError({
          message: wallClockMsg,
          trace: finalTrace,
          exitCode: null,
          traceFilePath: traceLogger.filePath,
        });
        err._trace = finalTrace;
        finish(() => reject(err));
      }
    }, 15_000);

    // Write prompt to stdin, then close it so claude knows input is done
    child.stdin!.write(prompt, "utf8");
    child.stdin!.end();

    // Parse stream-json line by line as it arrives. Each event resets the idle
    // timer (tool calls and retries count as activity) and surfaces to console.
    const rl = readline.createInterface({ input: child.stdout! });
    rl.on("line", (line: string) => {
      lastActivity = Date.now();
      if (!line.trim()) return;
      let evt: any;
      try {
        evt = JSON.parse(line);
      } catch {
        return; // non-JSON line (stray text) — ignore
      }
      handleStreamEvent(agent, evt, seen);
      collector.ingest(evt);
      traceLogger.append(evt);

      // Capture fallback text from assistant events (used only if no result event)
      if (evt.type === "assistant") {
        for (const block of evt.message?.content ?? []) {
          if (block.type === "text" && typeof block.text === "string") {
            fallbackText += block.text;
          }
        }
      }
    });

    child.stderr!.on("data", (data: Buffer) => {
      const chunk = data.toString();
      collector.appendStderr(chunk);
      traceLogger.append({ type: "stderr", chunk: chunk.slice(0, 4000), at: new Date().toISOString() });
    });

    child.on("error", (err) => {
      const finalTrace = collector.finalize(null);
      traceLogger.writeSummary(finalTrace);
      traceLogger.close();
      finish(() => {
        // spawn 失败（ENOENT 等）— 进程级故障，归类 transient
        const spawnErr = new ClaudeError({
          category: "transient",
          message: `Failed to spawn claude: ${err.message}`,
          runId: finalTrace.runId,
          tracePath: traceLogger.filePath,
          cause: err,
        });
        spawnErr._trace = finalTrace;
        reject(spawnErr);
      });
    });

    child.on("close", (code) => {
      const finalTrace = collector.finalize(code);
      traceLogger.writeSummary(finalTrace);
      traceLogger.close();

      finish(() => {
        if (code === 0 && finalTrace.resultEvent && !finalTrace.resultEvent.isError) {
          const result = finalTrace.resultEvent.result || fallbackText;
          resolve({
            result: result.trim(),
            trace: finalTrace,
            traceFilePath: traceLogger.filePath,
          });
          return;
        }

        // 失败：构造带分类的错误对象
        const baseMsg = `claude --agent ${agent} exited with code ${code}`;
        const err = classifyError({
          message: baseMsg,
          trace: finalTrace,
          exitCode: code,
          traceFilePath: traceLogger.filePath,
        });
        err._trace = finalTrace;
        reject(err);
      });
    });
  });
}

// 导出 ClaudeError 便于上层 catch 类型判断
export { ClaudeError } from "./errors.js";
export type { ClaudeErrorCategory } from "./errors.js";

/**
 * 带重试的 spawnClaude 入口（agent-loop 实际调用的 API）。
 *
 * 重试语义：
 * - transient（429/503/529/overloaded/进程级故障）→ 指数退避重试
 * - unknown → 给一次重试机会（可能是冷启动瞬时问题）
 * - permanent/business/watchdog → 直接抛出（重试无意义，烧 token）
 *
 * 重试在 runner 层做，不消耗 agent-loop 的 iteration 预算——意味着上游
 * 过载被吸收后，loop 仍能正常继续，不会因瞬时故障而提前 fail。
 *
 * 重试策略可通过环境变量覆盖（见 retry.ts:policyFromEnv）。
 *
 * 每次 attempt（无论成功失败）都会把 trace 写入 claude_invocation 表，
 * 用于事后取证和 token/cost 聚合分析。
 */
export async function spawnClaude(
  agent: string,
  prompt: string,
  cwd: string,
  options: SpawnClaudeOptions = {},
): Promise<string> {
  const policy = policyFromEnv();

  let lastResult: OnceResult | null = null;
  let lastError: ClaudeError | null = null;

  try {
    const outcome = await withRetry(
      async (attempt) => {
        if (attempt > 0) {
          console.log(
            `[claude] ${agent} 第 ${attempt + 1}/${policy.maxAttempts} 次尝试（重试）`,
          );
        }
        const r = await spawnClaudeOnce(agent, prompt, cwd, options);
        lastResult = r;
        return r;
      },
      policy,
      ({ error, nextAttempt, backoffMs }) => {
        console.warn(
          `[claude] ${agent} 调用失败 [${error.category}]，${Math.round(backoffMs / 1000)}s 后重试（${nextAttempt + 1}/${policy.maxAttempts}）`,
        );
      },
    );

    // 成功（含重试后成功）：写 metrics
    const finalTrace = outcome.result.trace;
    await recordInvocation(
      buildRecord({
        trace: finalTrace,
        attemptCount: outcome.attempts.length,
        error: null,
        traceFilePath: outcome.result.traceFilePath,
      }),
    );

    return outcome.result.result;
  } catch (err) {
    if (err instanceof ClaudeError) {
      const trace = (err._trace as ClaudeRunTrace | undefined) ?? null;
      if (trace) {
        // 失败也写 metrics：用最后一次 attempt 的 trace
        const attemptCount = err.retryHistory.length + 1;
        try {
          await recordInvocation(
            buildRecord({
              trace,
              attemptCount,
              error: err,
              traceFilePath: err.tracePath,
            }),
          );
        } catch (metricsErr) {
          console.warn(
            `[metrics] 失败时写入 metrics 异常（忽略）: ${metricsErr instanceof Error ? metricsErr.message : metricsErr}`,
          );
        }
      }
    }
    throw err;
  }
}
