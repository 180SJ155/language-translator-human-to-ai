-- Migration: Agent Loop Harness support
-- 1. Add 'verifying' to scheduler_job_status enum (verify-driven loop 的验证阶段)
-- 2. Add iterations jsonb column to scheduler_jobs (记录每轮验证/评审，供实时工作流可视化)

ALTER TYPE scheduler_job_status ADD VALUE IF NOT EXISTS 'verifying' AFTER 'executing';

ALTER TABLE scheduler_jobs ADD COLUMN IF NOT EXISTS iterations JSONB DEFAULT '[]'::jsonb;
