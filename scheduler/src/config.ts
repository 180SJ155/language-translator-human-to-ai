import path from "path";
import {fileURLToPath} from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  wit: {
    baseUrl: process.env.WIT_BASE_URL || "http://localhost:3000",
    // 个人访问令牌（PAT）：Web 端「个人设置」生成，用于按用户/角色精准拉取任务
    token: process.env.WIT_API_TOKEN || "",
  },

  workspace: {
    root: process.env.WORKSPACE_ROOT || "D:\\Work\\tisson",
  },

  polling: {
    cron: process.env.POLL_CRON || "*/5 * * * *",
    maxConcurrent: parseInt(process.env.MAX_CONCURRENT || "1", 10),
  },

  claude: {
    command: process.env.CLAUDE_COMMAND || "claude",
    maxTurns: parseInt(process.env.CLAUDE_MAX_TURNS || "20", 10),
    // Developer needs more turns for complex implementations; planner/reviewer use maxTurns
    developerMaxTurns: parseInt(
      process.env.CLAUDE_DEVELOPER_MAX_TURNS || "40",
      10,
    ),
    // Skip interactive permission prompts — required for headless/CI execution
    skipPermissions: process.env.CLAUDE_SKIP_PERMISSIONS !== "false",
    // Idle timeout: kill the agent if it produces no stdout for this many
    // minutes (the real signal of a hung subprocess, e.g. a blocking tool call
    // like `npm run dev`). Detects "stuck" without killing agents that are
    // just slow but still actively producing output.
    idleTimeoutMin: parseInt(process.env.CLAUDE_IDLE_TIMEOUT_MIN || "10", 10),
    // Hard wall-clock cap per agent, as a backstop. Developer gets more since
    // complex implementations legitimately take 30-45 min.
    developerMaxTimeoutMin: parseInt(
      process.env.CLAUDE_DEVELOPER_MAX_TIMEOUT_MIN || "60",
      10,
    ),
    maxTimeoutMin: parseInt(process.env.CLAUDE_MAX_TIMEOUT_MIN || "30", 10),
  },

  git: {
    autoPush: process.env.GIT_AUTO_PUSH === "true",
    branchPrefix: process.env.GIT_BRANCH_PREFIX || "wit/",
  },

  reflection: {
    enabled: process.env.REFLECTION_ENABLED !== "false",
    maxRetries: parseInt(process.env.REFLECTION_MAX_RETRIES || "3", 10),
    passGrades: (process.env.PASS_GRADES || "A,B")
      .split(",")
      .map((g) => g.trim()),
  },

  // ── Verification Harness ─────────────────────────────
  // 确定性验证闭环：自动探测目标项目的 build/typecheck/lint/test 命令并执行。
  harness: {
    enabled: process.env.HARNESS_ENABLED !== "false",
    // 首跑时自动安装依赖（pnpm/npm/yarn install 等）
    installDeps: process.env.HARNESS_INSTALL_DEPS !== "false",
    // 各验证步骤开关
    steps: {
      typecheck: process.env.HARNESS_TYPECHECK !== "false",
      lint: process.env.HARNESS_LINT !== "false",
      build: process.env.HARNESS_BUILD !== "false",
      test: process.env.HARNESS_TEST !== "false",
    },
    // 各步骤超时（分钟）
    timeouts: {
      installMs: parseInt(process.env.HARNESS_INSTALL_TIMEOUT_MIN || "15", 10) * 60_000,
      typecheckMs: parseInt(process.env.HARNESS_TYPECHECK_TIMEOUT_MIN || "5", 10) * 60_000,
      lintMs: parseInt(process.env.HARNESS_LINT_TIMEOUT_MIN || "5", 10) * 60_000,
      buildMs: parseInt(process.env.HARNESS_BUILD_TIMEOUT_MIN || "15", 10) * 60_000,
      testMs: parseInt(process.env.HARNESS_TEST_TIMEOUT_MIN || "15", 10) * 60_000,
    },
    // 命令名黑名单：探测到的 script 命令包含这些关键字则跳过（避免挂起型命令）
    hangyPatterns: (
      process.env.HARNESS_HANGY_PATTERNS ||
      "dev,watch,serve,start,storybook,--watch,-w"
    )
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean),
    // 单个验证结果输出保留的最大字符数
    maxOutputChars: parseInt(process.env.HARNESS_MAX_OUTPUT_CHARS || "8000", 10),
  },

  // ── Loop Engineering ─────────────────────────────────
  loop: {
    maxIterations: parseInt(process.env.LOOP_MAX_ITERATIONS || "5", 10),
    wallClockMs: parseInt(process.env.LOOP_WALLCLOCK_MIN || "90", 10) * 60_000,
    noProgressLimit: parseInt(process.env.LOOP_NO_PROGRESS_LIMIT || "2", 10),
  },

  notify: {
    enabled: process.env.NOTIFY_ENABLED !== "false",
    serverChanKey: process.env.SERVERCHAN_KEY || "",
  },

  db: {
    url: process.env.DATABASE_URL || "",
  },

  // ── Metrics（claude_invocation 表写入） ─────────────
  metrics: {
    enabled: process.env.METRICS_ENABLED !== "false",
  },

  // ── Upstream Health（滑动窗口，cron 派发门控）─────
  health: {
    enabled: process.env.UPSTREAM_HEALTH_ENABLED !== "false",
  },

  // ── Trace & Diagnostics ──────────────────────────────
  // 每次claude调用的完整事件流落盘路径（按 job 分目录）。
  // 失败时把 tracePath 附加到 errorMessage，解决 stream-json 模式下
  // stderr 为空、真实错误在 stdout 流中被丢弃的诊断盲点。
  trace: {
    enabled: process.env.TRACE_ENABLED !== "false",
    // 日志根目录（相对 scheduler 项目根）。设为绝对路径可放到独立磁盘。
    dir: process.env.TRACE_DIR || "logs",
    // job 完成后日志保留天数
    retentionDays: parseInt(process.env.TRACE_RETENTION_DAYS || "7", 10),
    // 单个 jsonl 文件大小上限（MB），超出后停止写入并打 warning（防御性）
    maxFileMb: parseInt(process.env.TRACE_MAX_FILE_MB || "50", 10),
    // 是否写入 raw stream-json 事件（默认 false：只落摘要 + 关键事件）
    rawOutput: process.env.TRACE_RAW_OUTPUT === "true",
  },
};
