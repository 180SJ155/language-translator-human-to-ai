-- Migration: 需求 PM 元数据
-- 为 requirements 增加 PM 维度字段（编号 / 优先级 / 部门 / 对接人 / 负责人 / 工时 / 排期），
-- 并新增 requirement_history 记录字段级变更，打通「需求管理信息 + 审计追溯」闭环。

-- ── Enums ──────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "public"."requirement_priority" AS ENUM('p0', 'p1', 'p2', 'p3');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── requirements 追加列 ────────────────────────────────
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "req_no" text;
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "priority" "requirement_priority" DEFAULT 'p2' NOT NULL;
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "department" text;
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "contact" text;
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "owner_id" uuid;
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "approved_hours" integer;
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "test_date" timestamp with time zone;
ALTER TABLE "requirements" ADD COLUMN IF NOT EXISTS "release_date" timestamp with time zone;

DO $$ BEGIN
  ALTER TABLE "requirements" ADD CONSTRAINT "requirements_req_no_unique" UNIQUE("req_no");
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "requirements" ADD CONSTRAINT "requirements_owner_id_users_id_fk"
    FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── requirement_history ────────────────────────────────
CREATE TABLE IF NOT EXISTS "requirement_history" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "requirement_id" uuid NOT NULL,
  "actor_id" uuid,
  "action" text NOT NULL,
  "changes" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "requirement_history" ADD CONSTRAINT "requirement_history_requirement_id_requirements_id_fk"
    FOREIGN KEY ("requirement_id") REFERENCES "requirements"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "requirement_history" ADD CONSTRAINT "requirement_history_actor_id_users_id_fk"
    FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "requirement_history_requirement_id_idx" ON "requirement_history" ("requirement_id");
