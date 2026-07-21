-- Migration: 多节点协同底座（M1）
-- users: 技能标签 + 通知偏好 + PAT 哈希
-- tasks: 角色 + 执行人 + AI 推荐执行人/理由

ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "skills" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_provider" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "notify_target_id" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "pat_token_hash" text;

ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "role_id" uuid;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "assignee_id" uuid;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "recommended_assignee_id" uuid;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "recommendation_reason" text;

DO $$ BEGIN
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_role_id_roles_id_fk"
    FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_id_users_id_fk"
    FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "tasks" ADD CONSTRAINT "tasks_recommended_assignee_id_users_id_fk"
    FOREIGN KEY ("recommended_assignee_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
