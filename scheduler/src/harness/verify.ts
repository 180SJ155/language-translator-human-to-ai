import { spawn } from "child_process";
import { config } from "../config.js";
import type {
  VerificationHarness,
  VerificationResult,
  VerificationStepKind,
} from "../types.js";

export interface RunCommandResult {
  exitCode: number | null;
  output: string;
  durationMs: number;
  timedOut: boolean;
}

/**
 * 按顺序执行 Harness 的验证步骤，捕获结构化结果。
 *
 * 采用 fail-fast：某一步失败后，其后的步骤标记为 skipped（编译不过时跑测试无意义），
 * 这样喂给 Agent 的反馈聚焦在「第一个真正阻塞的错误」上。
 */
export async function runVerification(
  targetDir: string,
  harness: VerificationHarness,
): Promise<VerificationResult[]> {
  const results: VerificationResult[] = [];
  let aborted = false;

  for (const s of harness.steps) {
    if (aborted) {
      results.push({
        kind: s.kind,
        command: s.command,
        passed: false,
        skipped: true,
        timedOut: false,
        exitCode: null,
        durationMs: 0,
        output: "（前一步验证失败，已跳过）",
      });
      continue;
    }

    const run = await runCommand(s.command, targetDir, s.timeoutMs);
    const passed = run.exitCode === 0 && !run.timedOut;
    results.push({
      kind: s.kind,
      command: s.command,
      passed,
      skipped: false,
      timedOut: run.timedOut,
      exitCode: run.exitCode,
      durationMs: run.durationMs,
      output: run.output,
    });

    if (!passed) aborted = true;
  }

  return results;
}

/**
 * 执行单条命令，带超时与输出截断。
 * 用 shell:true 以兼容 `pnpm run build`、`mvn -q -B test` 等复合命令。
 */
export function runCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<RunCommandResult> {
  return new Promise((resolve) => {
    const start = Date.now();
    let output = "";
    let timedOut = false;
    let settled = false;

    const child = spawn(command, {
      cwd,
      shell: true,
      env: {
        ...process.env,
        // 让 vitest / CRA / jest 等在 CI 模式下运行（禁用交互式 watch）
        CI: "1",
        FORCE_COLOR: "0",
      },
    });

    const cap = (chunk: Buffer) => {
      output += chunk.toString();
      const max = config.harness.maxOutputChars;
      if (output.length > max * 2) {
        // 保留头尾，中间截断，避免占用过多内存
        output =
          output.slice(0, max) +
          "\n...（输出过长，已截断中间部分）...\n" +
          output.slice(-max);
      }
    };

    child.stdout?.on("data", cap);
    child.stderr?.on("data", cap);

    const timer = setTimeout(() => {
      timedOut = true;
      output += `\n...（命令超时 ${Math.round(timeoutMs / 1000)}s，已终止）...\n`;
      killTree(child.pid);
    }, timeoutMs);

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode,
        output: truncate(output, config.harness.maxOutputChars),
        durationMs: Date.now() - start,
        timedOut,
      });
    };

    child.on("error", (err) => {
      output += `\n命令启动失败: ${err.message}\n`;
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.4);
  const tail = max - head;
  return (
    text.slice(0, head) +
    "\n...（输出过长，已截断）...\n" +
    text.slice(-tail)
  );
}

function killTree(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"]);
    } else {
      process.kill(-pid, "SIGKILL");
    }
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* 进程可能已退出 */
    }
  }
}

/** 供日志/反馈使用：把验证结果汇总为一行摘要 */
export function summarizeVerification(results: VerificationResult[]): string {
  if (results.length === 0) return "无验证步骤";
  return results
    .map((r) => {
      if (r.skipped) return `${labelOf(r.kind)}: ⏭️ 跳过`;
      if (r.timedOut) return `${labelOf(r.kind)}: ⏱️ 超时`;
      return `${labelOf(r.kind)}: ${r.passed ? "✅" : "❌"}`;
    })
    .join(" | ");
}

function labelOf(kind: VerificationStepKind | "install"): string {
  const map: Record<string, string> = {
    install: "依赖",
    typecheck: "类型检查",
    lint: "Lint",
    build: "构建",
    test: "测试",
  };
  return map[kind] ?? kind;
}
