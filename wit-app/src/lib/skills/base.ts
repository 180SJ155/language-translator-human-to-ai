/**
 * BaseSkill 抽象（P1）。
 *
 * 设计原则：
 *   - execute 签名刻意与 MCP tool 对齐，P4 把 execute 改为 MCP 调用即可，调用方零改动
 *   - parameters 用 JSON Schema 描述，直接喂给 OpenAI tools API
 *   - 上下文 ctx 提供 projectId / sessionId / userId，用于多项目隔离
 *   - 返回字符串：> 4000 字符自动截断（防 token 膨胀）
 */

export interface SkillContext {
  projectId?: string | null;
  sessionId: string;
  userId: string;
}

/** JSON Schema 参数描述，与 OpenAI tool function.parameters 同构 */
export type SkillParameters = Record<string, unknown>;

export interface BaseSkill {
  /** 全局唯一，snake_case；与 skills.name 对应 */
  readonly name: string;
  readonly description: string;
  /** OpenAI Chat Completion tool 的 parameters schema */
  readonly parameters: SkillParameters;
  /** 上下文预算（字符），超过 execute 返回时截断；默认 4000 */
  readonly maxOutputChars?: number;
  /** 执行 skill，返回字符串结果给 LLM 作为 tool result */
  execute(
    args: Record<string, string | number | boolean>,
    ctx: SkillContext,
  ): Promise<string>;
}

const DEFAULT_MAX_OUTPUT = 4000;

export function truncateOutput(text: string, max?: number): string {
  const limit = max ?? DEFAULT_MAX_OUTPUT;
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n\n... [已截断，原始长度 ${text.length} 字符]`;
}
