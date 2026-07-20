-- Migration: 项目级 AI 资产挂载（P4）
--   - project_agents / project_skills / project_mcps 三张多对多关联表
--   - is_default 用于"项目默认 agent"等场景
--   - 同一 project 内同目标 unique，防止重复挂载

CREATE TABLE IF NOT EXISTS "project_agents" (
  "project_id" uuid NOT NULL,
  "agent_id" uuid NOT NULL,
  "is_default" boolean DEFAULT false NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("project_id", "agent_id")
);

CREATE TABLE IF NOT EXISTS "project_skills" (
  "project_id" uuid NOT NULL,
  "skill_id" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("project_id", "skill_id")
);

CREATE TABLE IF NOT EXISTS "project_mcps" (
  "project_id" uuid NOT NULL,
  "mcp_id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("project_id", "mcp_id")
);

CREATE INDEX IF NOT EXISTS "project_agents_project_idx" ON "project_agents" ("project_id");
CREATE INDEX IF NOT EXISTS "project_skills_project_idx" ON "project_skills" ("project_id");
CREATE INDEX IF NOT EXISTS "project_mcps_project_idx" ON "project_mcps" ("project_id");

DO $$ BEGIN
  ALTER TABLE "project_agents" ADD CONSTRAINT "project_agents_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "project_agents" ADD CONSTRAINT "project_agents_agent_id_agents_id_fk"
    FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "project_skills" ADD CONSTRAINT "project_skills_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "project_mcps" ADD CONSTRAINT "project_mcps_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "project_mcps" ADD CONSTRAINT "project_mcps_mcp_id_mcps_id_fk"
    FOREIGN KEY ("mcp_id") REFERENCES "mcps"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
