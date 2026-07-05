import fs from "fs";
import path from "path";
import { config } from "../config.js";
import type { VerificationHarness, VerificationResult } from "../types.js";
import { runCommand } from "./verify.js";

/**
 * 按需安装依赖（首跑时）。
 * - Node：仅在 node_modules 缺失时执行 install。
 * - Maven/Python：直接执行 installCommand（幂等，重复执行代价低）。
 *
 * 返回 null 表示无需安装或探测不到安装命令；否则返回安装步骤的结构化结果。
 */
export async function ensureDependencies(
  targetDir: string,
  harness: VerificationHarness,
): Promise<VerificationResult | null> {
  if (!config.harness.installDeps) return null;
  if (!harness.installCommand) return null;

  if (harness.ecosystem === "node") {
    const nodeModules = path.join(targetDir, "node_modules");
    if (fs.existsSync(nodeModules)) {
      return null; // 已安装，跳过
    }
  }

  const timeoutMs = harness.installTimeoutMs ?? config.harness.timeouts.installMs;
  const run = await runCommand(harness.installCommand, targetDir, timeoutMs);
  const passed = run.exitCode === 0 && !run.timedOut;

  return {
    kind: "install",
    command: harness.installCommand,
    passed,
    skipped: false,
    timedOut: run.timedOut,
    exitCode: run.exitCode,
    durationMs: run.durationMs,
    output: run.output,
  };
}
