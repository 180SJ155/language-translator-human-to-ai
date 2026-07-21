-- 0029: spec-kit 融合核心数据模型（Phase A）
--   spec_items          结构化规格条目（从 BDD/clarify 提取）
--   spec_snapshots      规格快照（compile 时冻结，供 converge 对比）
--   spec_links          spec_item × task × test_case × defect 多对多追溯矩阵
--   consistency_runs    AI 一致性校验历史（含重试链）
--
-- 配套字段：
--   tasks.spec_item_ids  uuid[]    让 task 直接挂 spec_item
--   outputs.latest_consistency_run_id  外键指向最新一次校验
--   test_cases.source / last_run_status

-- ───────────────────────── spec_items ─────────────────────────

CREATE TABLE IF NOT EXISTS "spec_items" (
  "id"                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "requirement_id"       uuid NOT NULL REFERENCES "requirements"("id") ON DELETE CASCADE,
  "kind"                 text NOT NULL,
  "code"                 text NOT NULL,
  "title"                text NOT NULL,
  "description"          text NOT NULL,
  "acceptance_criteria"  text[] DEFAULT '{}'::text[],
  "source"               text NOT NULL DEFAULT 'user',
  "source_ref"           text,
  "status"               text NOT NULL DEFAULT 'active',
  "supersedes_id"        uuid REFERENCES "spec_items"("id") ON DELETE SET NULL,
  "created_at"           timestamptz NOT NULL DEFAULT now(),
  "updated_at"           timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_items_requirement_idx'
  ) THEN
    CREATE INDEX "spec_items_requirement_idx" ON "spec_items" ("requirement_id");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_items_req_code_uq'
  ) THEN
    CREATE UNIQUE INDEX "spec_items_req_code_uq"
      ON "spec_items" ("requirement_id", "code");
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ───────────────────────── spec_snapshots ─────────────────────────

CREATE TABLE IF NOT EXISTS "spec_snapshots" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "requirement_id"  uuid NOT NULL REFERENCES "requirements"("id") ON DELETE CASCADE,
  "version"         integer NOT NULL,
  "trigger"         text NOT NULL,
  "spec_items"      jsonb NOT NULL,
  "tasks_summary"   jsonb NOT NULL,
  "bdd_summary"     text,
  "machine_report"  jsonb,
  "ai_report"       jsonb,
  "created_at"      timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_snapshots_req_version_idx'
  ) THEN
    CREATE INDEX "spec_snapshots_req_version_idx"
      ON "spec_snapshots" ("requirement_id", "version");
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ───────────────────────── spec_links ─────────────────────────

CREATE TABLE IF NOT EXISTS "spec_links" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "project_id"      uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "requirement_id"  uuid NOT NULL REFERENCES "requirements"("id") ON DELETE CASCADE,
  "spec_item_id"    uuid REFERENCES "spec_items"("id") ON DELETE CASCADE,
  "task_id"         uuid REFERENCES "tasks"("id") ON DELETE CASCADE,
  "test_case_id"    uuid REFERENCES "test_cases"("id") ON DELETE CASCADE,
  "defect_id"       uuid REFERENCES "defects"("id") ON DELETE CASCADE,
  "link_type"       text NOT NULL,
  "evidence"        text,
  "created_by"      text NOT NULL DEFAULT 'ai',
  "created_at"      timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_links_project_idx'
  ) THEN
    CREATE INDEX "spec_links_project_idx" ON "spec_links" ("project_id");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_links_spec_item_idx'
  ) THEN
    CREATE INDEX "spec_links_spec_item_idx" ON "spec_links" ("spec_item_id");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_links_task_idx'
  ) THEN
    CREATE INDEX "spec_links_task_idx" ON "spec_links" ("task_id");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_links_test_case_idx'
  ) THEN
    CREATE INDEX "spec_links_test_case_idx" ON "spec_links" ("test_case_id");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'spec_links_defect_idx'
  ) THEN
    CREATE INDEX "spec_links_defect_idx" ON "spec_links" ("defect_id");
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ───────────────────────── consistency_runs ─────────────────────────

CREATE TABLE IF NOT EXISTS "consistency_runs" (
  "id"              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "requirement_id"  uuid NOT NULL REFERENCES "requirements"("id") ON DELETE CASCADE,
  "output_id"       uuid REFERENCES "outputs"("id") ON DELETE CASCADE,
  "snapshot_id"     uuid REFERENCES "spec_snapshots"("id") ON DELETE SET NULL,
  "attempt_no"      integer NOT NULL DEFAULT 1,
  "trigger"         text NOT NULL DEFAULT 'compile',
  "machine_report"  jsonb,
  "ai_report"       jsonb,
  "fix_hints"       jsonb,
  "status"          text NOT NULL DEFAULT 'running',
  "duration_ms"     integer,
  "error"           text,
  "created_at"      timestamptz NOT NULL DEFAULT now(),
  "completed_at"    timestamptz
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'consistency_runs_req_created_idx'
  ) THEN
    CREATE INDEX "consistency_runs_req_created_idx"
      ON "consistency_runs" ("requirement_id", "created_at");
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ───────────────────────── 配套字段 ─────────────────────────

ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "spec_item_ids" uuid[] DEFAULT '{}';

ALTER TABLE "outputs"
  ADD COLUMN IF NOT EXISTS "latest_consistency_run_id" uuid
  REFERENCES "consistency_runs"("id") ON DELETE SET NULL;

ALTER TABLE "test_cases"
  ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'human';

ALTER TABLE "test_cases"
  ADD COLUMN IF NOT EXISTS "last_run_status" text;
