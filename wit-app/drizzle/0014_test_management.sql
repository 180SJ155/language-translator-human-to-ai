-- Migration: 测试管理
-- 新增测试用例 / 执行批次 / 批次-用例 / 缺陷 / 缺陷状态历史，
-- 打通「测试用例 + 执行批次 + 缺陷管理」最小可产品化闭环。

-- ── Enums ──────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "public"."test_case_type" AS ENUM(
    'functional', 'api', 'ui', 'integration', 'e2e', 'performance', 'security'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."test_case_priority" AS ENUM('p0', 'p1', 'p2', 'p3');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."test_case_status" AS ENUM('draft', 'active', 'deprecated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."test_run_type" AS ENUM('manual', 'automated');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."test_run_status" AS ENUM(
    'pending', 'running', 'passed', 'failed', 'aborted'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."test_run_case_status" AS ENUM(
    'pending', 'running', 'passed', 'failed', 'blocked', 'skipped'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."defect_severity" AS ENUM(
    'critical', 'major', 'minor', 'trivial'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."defect_priority" AS ENUM('p0', 'p1', 'p2', 'p3');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "public"."defect_status" AS ENUM(
    'open', 'in_progress', 'resolved', 'closed', 'reopened', 'rejected'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── test_cases ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "test_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "requirement_id" uuid,
  "task_id" uuid,
  "case_no" text NOT NULL,
  "title" text NOT NULL,
  "type" "test_case_type" DEFAULT 'functional' NOT NULL,
  "priority" "test_case_priority" DEFAULT 'p2' NOT NULL,
  "preconditions" text,
  "steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "expected_result" text,
  "status" "test_case_status" DEFAULT 'draft' NOT NULL,
  "creator_id" uuid,
  "assignee_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "test_cases_case_no_unique" UNIQUE("case_no")
);

DO $$ BEGIN
  ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_requirement_id_requirements_id_fk"
    FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_task_id_tasks_id_fk"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_creator_id_users_id_fk"
    FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_assignee_id_users_id_fk"
    FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "test_cases_project_id_idx" ON "test_cases" ("project_id");
CREATE INDEX IF NOT EXISTS "test_cases_requirement_id_idx" ON "test_cases" ("requirement_id");
CREATE INDEX IF NOT EXISTS "test_cases_task_id_idx" ON "test_cases" ("task_id");

-- ── test_runs ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "test_runs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "version" text,
  "name" text NOT NULL,
  "type" "test_run_type" DEFAULT 'manual' NOT NULL,
  "status" "test_run_status" DEFAULT 'pending' NOT NULL,
  "triggered_by_id" uuid,
  "started_at" timestamp with time zone,
  "finished_at" timestamp with time zone,
  "total_count" integer DEFAULT 0 NOT NULL,
  "passed_count" integer DEFAULT 0 NOT NULL,
  "failed_count" integer DEFAULT 0 NOT NULL,
  "blocked_count" integer DEFAULT 0 NOT NULL,
  "skipped_count" integer DEFAULT 0 NOT NULL,
  "summary" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "test_runs" ADD CONSTRAINT "test_runs_triggered_by_id_users_id_fk"
    FOREIGN KEY ("triggered_by_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "test_runs_project_id_idx" ON "test_runs" ("project_id");

-- ── test_run_cases ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS "test_run_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "run_id" uuid NOT NULL,
  "case_id" uuid NOT NULL,
  "status" "test_run_case_status" DEFAULT 'pending' NOT NULL,
  "actual_result" text,
  "executor_id" uuid,
  "executed_at" timestamp with time zone,
  "duration_ms" integer,
  "error_message" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "test_run_cases" ADD CONSTRAINT "test_run_cases_run_id_test_runs_id_fk"
    FOREIGN KEY ("run_id") REFERENCES "test_runs"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "test_run_cases" ADD CONSTRAINT "test_run_cases_case_id_test_cases_id_fk"
    FOREIGN KEY ("case_id") REFERENCES "test_cases"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "test_run_cases" ADD CONSTRAINT "test_run_cases_executor_id_users_id_fk"
    FOREIGN KEY ("executor_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "test_run_cases_run_case_uq" ON "test_run_cases" ("run_id", "case_id");
CREATE INDEX IF NOT EXISTS "test_run_cases_run_id_idx" ON "test_run_cases" ("run_id");
CREATE INDEX IF NOT EXISTS "test_run_cases_case_id_idx" ON "test_run_cases" ("case_id");

-- ── defects ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "defects" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "requirement_id" uuid,
  "task_id" uuid,
  "test_case_id" uuid,
  "test_run_id" uuid,
  "defect_no" text NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "severity" "defect_severity" DEFAULT 'major' NOT NULL,
  "priority" "defect_priority" DEFAULT 'p2' NOT NULL,
  "status" "defect_status" DEFAULT 'open' NOT NULL,
  "reporter_id" uuid,
  "assignee_id" uuid,
  "resolution" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "closed_at" timestamp with time zone,
  CONSTRAINT "defects_defect_no_unique" UNIQUE("defect_no")
);

DO $$ BEGIN
  ALTER TABLE "defects" ADD CONSTRAINT "defects_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "defects" ADD CONSTRAINT "defects_requirement_id_requirements_id_fk"
    FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "defects" ADD CONSTRAINT "defects_task_id_tasks_id_fk"
    FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "defects" ADD CONSTRAINT "defects_test_case_id_test_cases_id_fk"
    FOREIGN KEY ("test_case_id") REFERENCES "test_cases"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "defects" ADD CONSTRAINT "defects_test_run_id_test_runs_id_fk"
    FOREIGN KEY ("test_run_id") REFERENCES "test_runs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "defects" ADD CONSTRAINT "defects_reporter_id_users_id_fk"
    FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "defects" ADD CONSTRAINT "defects_assignee_id_users_id_fk"
    FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "defects_project_id_idx" ON "defects" ("project_id");
CREATE INDEX IF NOT EXISTS "defects_status_idx" ON "defects" ("status");
CREATE INDEX IF NOT EXISTS "defects_test_case_id_idx" ON "defects" ("test_case_id");
CREATE INDEX IF NOT EXISTS "defects_test_run_id_idx" ON "defects" ("test_run_id");

-- ── defect_history ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS "defect_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "defect_id" uuid NOT NULL,
  "actor_id" uuid,
  "from_status" "defect_status",
  "to_status" "defect_status" NOT NULL,
  "comment" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "defect_history" ADD CONSTRAINT "defect_history_defect_id_defects_id_fk"
    FOREIGN KEY ("defect_id") REFERENCES "defects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "defect_history" ADD CONSTRAINT "defect_history_actor_id_users_id_fk"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "defect_history_defect_id_idx" ON "defect_history" ("defect_id");
