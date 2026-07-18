-- Migration: 测试闭环
-- 新增任务状态 to_test / testing，并为任务增加 AI 生成的测试用例列

ALTER TYPE "task_status" ADD VALUE IF NOT EXISTS 'to_test' BEFORE 'completed';
ALTER TYPE "task_status" ADD VALUE IF NOT EXISTS 'testing' BEFORE 'completed';

ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "test_cases" jsonb DEFAULT '[]'::jsonb;
