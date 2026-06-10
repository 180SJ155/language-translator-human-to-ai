import path from "path";
import {fileURLToPath} from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  wit: {
    baseUrl: process.env.WIT_BASE_URL || "http://localhost:3000",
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

  notify: {
    enabled: process.env.NOTIFY_ENABLED !== "false",
    serverChanKey: process.env.SERVERCHAN_KEY || "",
  },

  db: {
    url: process.env.DATABASE_URL || "",
  },
};
