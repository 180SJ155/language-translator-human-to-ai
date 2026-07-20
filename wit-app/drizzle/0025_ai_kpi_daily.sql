-- Migration: AI 产出度量日表（P5）
--   - ai_kpi_daily 按用户×项目×日维度汇总 ai_usage_events
--   - 三个核心复合 KPI：
--       TER (Token Efficiency Ratio)     = tokens_out / tokens_in
--       ACR (Active Conversation Ratio)  = chat_message_total / active_session_count
--       AOQ (AI Output Quality)          = success_count / total_count
--   - 由定时任务（BullMQ）每日凌晨汇总前一天数据，前端可直接读

CREATE TABLE IF NOT EXISTS "ai_kpi_daily" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "date" date NOT NULL,
  "user_id" uuid,
  "project_id" uuid,
  "chat_message_total" integer DEFAULT 0 NOT NULL,
  "prototype_total" integer DEFAULT 0 NOT NULL,
  "analysis_total" integer DEFAULT 0 NOT NULL,
  "tool_call_total" integer DEFAULT 0 NOT NULL,
  "tokens_in_total" bigint DEFAULT 0 NOT NULL,
  "tokens_out_total" bigint DEFAULT 0 NOT NULL,
  "active_session_count" integer DEFAULT 0 NOT NULL,
  "success_count" integer DEFAULT 0 NOT NULL,
  "failure_count" integer DEFAULT 0 NOT NULL,
  "ter" real,  -- tokens_out / tokens_in（in=0 时为 NULL）
  "acr" real,  -- chat_message_total / active_session_count（session=0 时为 NULL）
  "aoq" real,  -- success_count / (success+failure)（total=0 时为 NULL）
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("date", "user_id", "project_id")
);

CREATE INDEX IF NOT EXISTS "ai_kpi_date_idx" ON "ai_kpi_daily" ("date");
CREATE INDEX IF NOT EXISTS "ai_kpi_user_idx" ON "ai_kpi_daily" ("user_id");
CREATE INDEX IF NOT EXISTS "ai_kpi_project_idx" ON "ai_kpi_daily" ("project_id");

DO $$ BEGIN
  ALTER TABLE "ai_kpi_daily" ADD CONSTRAINT "ai_kpi_daily_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;
