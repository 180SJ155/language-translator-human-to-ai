-- Migration: Allow multiple scheduler_jobs per task (1:N relationship)
-- Drop the unique constraint on task_id so a task can have many job records

ALTER TABLE scheduler_jobs DROP CONSTRAINT IF EXISTS scheduler_jobs_task_id_unique;
