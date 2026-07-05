/**
 * @deprecated 编排逻辑已迁移到 `loop/agent-loop.ts`（自主 Agent Loop + 验证 Harness）。
 * 本文件仅保留向后兼容的导出别名，供旧引用平滑过渡。
 */
import { runAgentLoop } from "./loop/agent-loop.js";

export type { ExecutionResult } from "./loop/agent-loop.js";
export { runAgentLoop } from "./loop/agent-loop.js";

/** @deprecated 请改用 runAgentLoop */
export const executeTask = runAgentLoop;

/** @deprecated 请改用 runAgentLoop */
export const executeRequirement = runAgentLoop;
