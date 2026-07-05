import { spawn, type ChildProcess } from "child_process";
import readline from "readline";
import { config } from "../config.js";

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

/**
 * Spawn a Claude Code CLI agent, pipe the prompt via stdin, and stream back
 * the final assistant text. Keeps idle + wall-clock watchdogs and guarantees
 * the child is killed & de-registered on any exit path.
 */
export async function spawnClaude(
  agent: string,
  prompt: string,
  cwd: string,
): Promise<string> {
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
    let finalResult = "";  // final assistant text, captured from the result event
    let fallbackText = ""; // accumulated assistant text, used if no result event
    let stderr = "";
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
    }, 120_000);

    // Idle watchdog: kill if no stream events for idleTimeoutMs.
    const idleTimer = setInterval(() => {
      if (Date.now() - lastActivity >= idleTimeoutMs) {
        const idleMin = Math.round((Date.now() - lastActivity) / 60_000);
        console.error(`[claude] ${agent} 空闲 ${idleMin} 分钟无输出，判定卡死，终止子进程`);
        killChild(child);
        finish(() =>
          reject(
            new Error(
              `${agent} 子进程空闲超过 ${config.claude.idleTimeoutMin} 分钟无输出（疑似执行了阻塞型调用，如 dev server / watch）`,
            ),
          ),
        );
      }
    }, 10_000);

    // Wall-clock backstop: kill if total runtime exceeds maxTimeoutMs.
    const maxTimer = setInterval(() => {
      if (Date.now() - startTime >= maxTimeoutMs) {
        const runMin = Math.round((Date.now() - startTime) / 60_000);
        console.error(`[claude] ${agent} 运行 ${runMin} 分钟达到墙钟上限，终止子进程`);
        killChild(child);
        const capMin = implementationAgent
          ? config.claude.developerMaxTimeoutMin
          : config.claude.maxTimeoutMin;
        finish(() =>
          reject(new Error(`${agent} 子进程运行超过 ${capMin} 分钟墙钟上限`)),
        );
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
      if (evt.type === "result" && typeof evt.result === "string") {
        finalResult = evt.result;
      } else if (evt.type === "assistant") {
        for (const block of evt.message?.content ?? []) {
          if (block.type === "text" && typeof block.text === "string") {
            fallbackText += block.text;
          }
        }
      }
    });

    child.stderr!.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.on("error", (err) => {
      finish(() => reject(new Error(`Failed to spawn claude: ${err.message}`)));
    });

    child.on("close", (code) => {
      finish(() => {
        if (code === 0) {
          resolve((finalResult || fallbackText).trim());
        } else {
          reject(
            new Error(
              `claude --agent ${agent} exited with code ${code}\nstderr: ${stderr}`,
            ),
          );
        }
      });
    });
  });
}
