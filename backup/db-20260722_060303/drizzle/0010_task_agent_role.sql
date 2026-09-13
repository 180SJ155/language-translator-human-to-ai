-- Migration: 任务角色改为直接存 Agent 特化角色字符串
-- roles 表存放的是「用户权限角色」，与「任务所需 Agent 角色」语义不同，
-- 故弃用 tasks.role_id（FK→roles），改用 agent_role 文本列
-- 取值：frontend | backend | dba | test | fullstack

ALTER TABLE "tasks" DROP CONSTRAINT IF EXISTS "tasks_role_id_roles_id_fk";
ALTER TABLE "tasks" DROP COLUMN IF EXISTS "role_id";
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "agent_role" text;
