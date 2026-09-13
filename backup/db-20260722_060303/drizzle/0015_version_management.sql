-- Migration: 版本管理与审批
-- 新增 versions / version_requirements / version_approvals，
-- 打通「发版计划 + 关联需求 + 审批流转」最小可产品化闭环。

-- ── Enums ──────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "public"."version_status" AS ENUM(
    'pending', 'reviewing', 'released', 'rolled_back'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."approval_status" AS ENUM(
    'pending', 'approved', 'rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── versions ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "version" text NOT NULL,
  "status" "version_status" DEFAULT 'pending' NOT NULL,
  "owner_id" uuid,
  "planned_at" timestamp with time zone,
  "released_at" timestamp with time zone,
  "release_notes" text,
  "rollback_note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "versions" ADD CONSTRAINT "versions_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "versions" ADD CONSTRAINT "versions_owner_id_users_id_fk"
    FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "versions_project_id_idx" ON "versions" ("project_id");

-- ── version_requirements ───────────────────────────────
CREATE TABLE IF NOT EXISTS "version_requirements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "version_id" uuid NOT NULL,
  "requirement_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "version_requirements" ADD CONSTRAINT "version_requirements_version_id_versions_id_fk"
    FOREIGN KEY ("version_id") REFERENCES "versions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "version_requirements" ADD CONSTRAINT "version_requirements_requirement_id_requirements_id_fk"
    FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "version_requirements_version_req_uq" ON "version_requirements" ("version_id", "requirement_id");
CREATE INDEX IF NOT EXISTS "version_requirements_version_id_idx" ON "version_requirements" ("version_id");
CREATE INDEX IF NOT EXISTS "version_requirements_requirement_id_idx" ON "version_requirements" ("requirement_id");

-- ── version_approvals ──────────────────────────────────
CREATE TABLE IF NOT EXISTS "version_approvals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "version_id" uuid NOT NULL,
  "reviewer_id" uuid,
  "status" "approval_status" DEFAULT 'pending' NOT NULL,
  "comment" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "version_approvals" ADD CONSTRAINT "version_approvals_version_id_versions_id_fk"
    FOREIGN KEY ("version_id") REFERENCES "versions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "version_approvals" ADD CONSTRAINT "version_approvals_reviewer_id_users_id_fk"
    FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "version_approvals_version_id_idx" ON "version_approvals" ("version_id");
