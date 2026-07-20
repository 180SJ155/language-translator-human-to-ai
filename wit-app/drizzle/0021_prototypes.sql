-- Migration: 原型生成与在线预览（P3）
--   - prototypes 表存 AI 生成的单文件原型（HTML 或 React standalone）
--   - 通过 /preview/[id]?token=... 公开渲染（iframe sandbox="allow-scripts"）
--   - status: pending → generating → ready | error

DO $$ BEGIN
  CREATE TYPE prototype_framework AS ENUM ('html', 'react-standalone');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE prototype_status AS ENUM ('pending', 'generating', 'ready', 'error');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "prototypes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "session_id" uuid,
  "requirement_id" uuid,
  "project_id" uuid,
  "title" text NOT NULL DEFAULT '未命名原型',
  "description" text,
  "framework" prototype_framework NOT NULL DEFAULT 'html',
  "source" text NOT NULL DEFAULT '',
  "preview_token" text NOT NULL,
  "status" prototype_status NOT NULL DEFAULT 'pending',
  "error" text,
  "version" integer NOT NULL DEFAULT 1,
  "creator_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "prototypes_session_idx" ON "prototypes" ("session_id");
CREATE INDEX IF NOT EXISTS "prototypes_project_idx" ON "prototypes" ("project_id");
CREATE INDEX IF NOT EXISTS "prototypes_creator_idx" ON "prototypes" ("creator_id");
CREATE UNIQUE INDEX IF NOT EXISTS "prototypes_preview_token_uniq" ON "prototypes" ("preview_token");

DO $$ BEGIN
  ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_session_id_chat_sessions_id_fk"
    FOREIGN KEY ("session_id") REFERENCES "chat_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_requirement_id_requirements_id_fk"
    FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "prototypes" ADD CONSTRAINT "prototypes_creator_id_users_id_fk"
    FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;
