-- Migration: AI 产出度量事件流（P5）
--   - ai_usage_events 是 append-only 的事件表，记录每次 AI 调用的事实
--   - 触发点：chat 消息完成 / 原型生成完成 / requirement analysis 完成 / agent skill 调用
--   - 上层 KPI（ai_kpi_daily）通过周期性 rollup 计算汇总

DO $$ BEGIN
  CREATE TYPE ai_usage_kind AS ENUM (
    'chat_message',
    'prototype',
    'analysis',
    'tool_call',
    'requirement_compile'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ai_usage_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "kind" ai_usage_kind NOT NULL,
  "user_id" uuid,
  "project_id" uuid,
  "session_id" uuid,
  "requirement_id" uuid,
  "tokens_in" integer DEFAULT 0 NOT NULL,
  "tokens_out" integer DEFAULT 0 NOT NULL,
  "duration_ms" integer,
  "model_provider" text,
  "model_name" text,
  "agent_id" uuid,
  "skill_name" text,
  "success" boolean DEFAULT true NOT NULL,
  "error" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "ai_usage_user_idx" ON "ai_usage_events" ("user_id");
CREATE INDEX IF NOT EXISTS "ai_usage_project_idx" ON "ai_usage_events" ("project_id");
CREATE INDEX IF NOT EXISTS "ai_usage_kind_idx" ON "ai_usage_events" ("kind");
CREATE INDEX IF NOT EXISTS "ai_usage_created_idx" ON "ai_usage_events" ("created_at");

DO $$ BEGIN
  ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;
