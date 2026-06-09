-- Migration: Task scheduler optimization
-- 1. Add 'ai_completed' to task_status enum
-- 2. Add branch_name column to tasks
-- 3. Migrate scheduler_jobs from requirement_id to task_id

-- Step 1: Add new enum value
ALTER TYPE task_status ADD VALUE IF NOT EXISTS 'ai_completed' AFTER 'in_progress';

-- Step 2: Add branch_name to tasks
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS branch_name TEXT;

-- Step 3: Migrate scheduler_jobs to reference tasks instead of requirements
-- Drop old constraint and index
ALTER TABLE scheduler_jobs DROP CONSTRAINT IF EXISTS scheduler_jobs_requirement_id_unique;
ALTER TABLE scheduler_jobs DROP CONSTRAINT IF EXISTS scheduler_jobs_requirement_id_requirements_id_fk;
DROP INDEX IF EXISTS idx_scheduler_jobs_requirement;

-- Add task_id column
ALTER TABLE scheduler_jobs ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES tasks(id) ON DELETE CASCADE;

-- Remove old requirement_id column (existing data will be lost — acceptable for dev stage)
ALTER TABLE scheduler_jobs DROP COLUMN IF EXISTS requirement_id;

-- Add unique constraint and index on task_id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'scheduler_jobs_task_id_unique'
  ) THEN
    ALTER TABLE scheduler_jobs ADD CONSTRAINT scheduler_jobs_task_id_unique UNIQUE(task_id);
  END IF;
END$$;
CREATE INDEX IF NOT EXISTS idx_scheduler_jobs_task ON scheduler_jobs(task_id);
