import type { AgentRole } from "../types.js";

/**
 * 把任务角色映射到具体的 claude --agent 名称。
 * 角色特化 Agent（frontend/backend/dba/test）打破单一 Developer 的局限；
 * 未知或缺省角色回退到通用 developer 兜底。
 */
export function selectAgent(role?: AgentRole | string | null): string {
  switch (role) {
    case "frontend":
      return "frontend";
    case "backend":
      return "backend";
    case "dba":
      return "dba";
    case "test":
      return "test";
    case "fullstack":
    default:
      return "developer";
  }
}
