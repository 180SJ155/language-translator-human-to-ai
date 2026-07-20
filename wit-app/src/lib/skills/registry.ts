/**
 * Skill 注册表（P1）。
 *
 *   - 内置 skill 在进程启动时通过 registerBuiltinSkills 注册
 *   - 用户自定义 prompt skill / MCP 桥接 skill 通过 DB 行 + 动态加载
 *   - runChat 通过 listActiveSkills(ctx, skillIds) 解析本次对话激活的 skill 列表
 */

import type {BaseSkill} from "./base";
import {webSearchSkill} from "./builtin/web-search";
import {knowledgeSearchSkill} from "./builtin/knowledge-search";
import {codeSearchSkill} from "./builtin/code-search";

const registry = new Map<string, BaseSkill>();

let builtinInitialized = false;

/** 注册一个 skill 实例。同名注册会被忽略（防止 hot reload 重复注册）。 */
export function registerSkill(skill: BaseSkill) {
  registry.set(skill.name, skill);
}

/** 进程级一次性注册所有内置 skill。 */
export function ensureBuiltinSkillsRegistered() {
  if (builtinInitialized) return;
  builtinInitialized = true;
  registerSkill(webSearchSkill);
  registerSkill(knowledgeSearchSkill);
  registerSkill(codeSearchSkill);
}

export function getSkill(name: string): BaseSkill | undefined {
  ensureBuiltinSkillsRegistered();
  return registry.get(name);
}

export function listBuiltinSkills(): BaseSkill[] {
  ensureBuiltinSkillsRegistered();
  return Array.from(registry.values());
}

/**
 * 返回当前对话激活的 skill 列表。
 *
 * 入参 skillIds 是已合并好的最终列表（session.metadata.skillIds + agent.skillIds + project_skills）。
 * 调用方（runner.ts）负责在数据库层解析合并，避免 registry 直接依赖 DB。
 */
export function listActiveSkills(
  metadata: {skillIds?: string[]} | null | undefined,
): BaseSkill[] {
  ensureBuiltinSkillsRegistered();
  const ids = metadata?.skillIds ?? [];
  if (ids.length === 0) return [];
  return ids
    .map((id) => registry.get(id))
    .filter((s): s is BaseSkill => !!s);
}
