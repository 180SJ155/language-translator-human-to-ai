-- Migration: MCP 连接管理（P4）
--   - mcps 表存 MCP server 连接配置（stdio / sse / http）
--   - credentials_encrypted 用 AES-256-GCM 加密（参考 projects.repoTokenEncrypted）
--   - skills 表追加 mcp_id 外键，让 MCP tool 自动注册为 skill

DO $$ BEGIN
  CREATE TYPE mcp_transport AS ENUM ('stdio', 'sse', 'http');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "mcps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text UNIQUE NOT NULL,
  "description" text,
  "transport" mcp_transport NOT NULL DEFAULT 'stdio',
  "config" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "credentials_encrypted" text,
  "is_enabled" boolean DEFAULT true NOT NULL,
  "creator_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "mcps_creator_idx" ON "mcps" ("creator_id");
CREATE INDEX IF NOT EXISTS "mcps_enabled_idx" ON "mcps" ("is_enabled");

DO $$ BEGIN
  ALTER TABLE "mcps" ADD CONSTRAINT "mcps_creator_id_users_id_fk"
    FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

-- skills.mcp_id 已在 0019 建好（uuid 列），这里补外键
DO $$ BEGIN
  ALTER TABLE "skills" ADD CONSTRAINT "skills_mcp_id_mcps_id_fk"
    FOREIGN KEY ("mcp_id") REFERENCES "mcps"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;
