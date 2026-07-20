-- Migration: 通用聊天会话 chat_sessions / chat_messages
-- 解耦 conversations 表（强绑 requirementId），让 wit-app 升级为通用 AI 协作平台。
--  - chat_sessions: 独立会话实体，可绑定 project / requirement（均可空，cascade / set null）
--  - chat_messages: 会话消息（user / assistant / tool / system），含 token 计数与 tool_calls 结构
-- P1+ 阶段会在 metadata 上叠加 skillIds / contextMode，无需改 schema。

CREATE TABLE IF NOT EXISTS "chat_session_visibility" AS (
  SELECT 'private'::text AS value UNION ALL SELECT 'shared'
);
DROP TABLE IF EXISTS "chat_session_visibility";
DO $$ BEGIN
  CREATE TYPE chat_session_visibility AS ENUM ('private', 'shared');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "chat_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "title" text NOT NULL,
  "user_id" uuid NOT NULL,
  "project_id" uuid,
  "requirement_id" uuid,
  "agent_id" uuid,
  "visibility" chat_session_visibility DEFAULT 'private' NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "last_message_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_requirement_id_requirements_id_fk"
    FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "chat_sessions_user_id_idx" ON "chat_sessions" ("user_id");
CREATE INDEX IF NOT EXISTS "chat_sessions_project_id_idx" ON "chat_sessions" ("project_id");
CREATE INDEX IF NOT EXISTS "chat_sessions_last_message_at_idx" ON "chat_sessions" ("last_message_at" DESC);

-- 消息表
DO $$ BEGIN
  CREATE TYPE chat_message_role AS ENUM ('user', 'assistant', 'tool', 'system');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "chat_messages" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "session_id" uuid NOT NULL,
  "role" chat_message_role NOT NULL,
  "content" text NOT NULL,
  "tool_calls" jsonb,
  "attachments" jsonb,
  "tokens_in" integer DEFAULT 0 NOT NULL,
  "tokens_out" integer DEFAULT 0 NOT NULL,
  "error" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

DO $$ BEGIN
  ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_session_id_chat_sessions_id_fk"
    FOREIGN KEY ("session_id") REFERENCES "chat_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "chat_messages_session_created_idx"
  ON "chat_messages" ("session_id", "created_at");
