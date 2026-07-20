-- Migration: claude_invocation 表
-- 记录 scheduler 每次调用 claude CLI 的元数据与结果，用于：
--  1. 诊断 stderr 为空的失败（配合 trace jsonl 文件）
--  2. 统计 token / cost / duration 分布
--  3. 触发上游健康窗口（scheduler 进程内维护滑动窗口）
-- scheduler 通过 DATABASE_URL 直连写入（绕过 WIT API），失败时只 warn 不阻塞主流程。

CREATE TABLE IF NOT EXISTS "claude_invocation" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "run_id" uuid UNIQUE NOT NULL,
  "job_id" uuid,
  "task_id" uuid,
  "agent" varchar(64) NOT NULL,
  "iteration" integer,
  "started_at" timestamptz NOT NULL DEFAULT now(),
  "ended_at" timestamptz,
  "duration_ms" integer,
  "exit_code" integer,
  "status" varchar(32) NOT NULL,
  "error_category" varchar(32),
  "error_message" text,
  "upstream_status" integer,
  "upstream_message" text,
  "tokens_in" integer DEFAULT 0,
  "tokens_out" integer DEFAULT 0,
  "cache_read_tokens" integer DEFAULT 0,
  "cache_creation_tokens" integer DEFAULT 0,
  "cost_usd" numeric(10, 6) DEFAULT 0,
  "num_turns" integer DEFAULT 0,
  "total_events" integer DEFAULT 0,
  "retry_attempts" integer DEFAULT 0,
  "trace_path" varchar(1024),
  "created_at" timestamptz NOT NULL DEFAULT now()
);

-- 关联 scheduler_jobs（IF NOT EXISTS 防 job 表 schema 差异）
DO $$ BEGIN
  ALTER TABLE "claude_invocation" ADD CONSTRAINT "claude_invocation_job_id_scheduler_jobs_id_fk"
    FOREIGN KEY ("job_id") REFERENCES "scheduler_jobs"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_table OR undefined_column) THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "claude_invocation_job_id_idx" ON "claude_invocation" ("job_id");
CREATE INDEX IF NOT EXISTS "claude_invocation_status_idx" ON "claude_invocation" ("status", "started_at");
CREATE INDEX IF NOT EXISTS "claude_invocation_agent_started_idx" ON "claude_invocation" ("agent", "started_at");
CREATE INDEX IF NOT EXISTS "claude_invocation_error_category_idx" ON "claude_invocation" ("error_category", "started_at");
