-- Migration: Skill 框架（P1）
--   - 内置 skill (builtin)：代码内置的 BaseSkill 子类，DB 里只是占位 + 启用状态
--   - 提示词 skill (prompt)：仅存 prompt_template + parameters_schema，由 LLM 决定调用
--   - 远程 skill (remote)：MCP 桥接的 skill（P4 落地），DB 里存 mcp_id + tool_name
-- skill_ids 在 chat_sessions.metadata 里以 JSONB 数组形式存储，不改 schema。

DO $$ BEGIN
  CREATE TYPE skill_kind AS ENUM ('builtin', 'prompt', 'remote');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "skills" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text UNIQUE NOT NULL,
  "kind" skill_kind NOT NULL DEFAULT 'builtin',
  "description" text,
  "parameters_schema" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "prompt_template" text,
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "is_enabled" boolean DEFAULT true NOT NULL,
  "creator_id" uuid,
  "mcp_id" uuid,
  "tool_name" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE "skills" ADD CONSTRAINT "skills_creator_id_users_id_fk"
    FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "skills_kind_idx" ON "skills" ("kind");
CREATE INDEX IF NOT EXISTS "skills_enabled_idx" ON "skills" ("is_enabled");
