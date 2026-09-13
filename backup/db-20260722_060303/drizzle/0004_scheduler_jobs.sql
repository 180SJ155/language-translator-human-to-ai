CREATE TYPE scheduler_job_status AS ENUM (
  'pending', 'planning', 'executing', 'reviewing', 'done', 'failed'
);

CREATE TABLE scheduler_jobs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id  UUID NOT NULL UNIQUE REFERENCES requirements(id) ON DELETE CASCADE,
  status          scheduler_job_status NOT NULL DEFAULT 'pending',
  branch_name     TEXT,
  execution_plan  JSONB,
  review_report   TEXT,
  review_grade    TEXT,
  result_summary  TEXT,
  error_message   TEXT,
  attempt_count   INTEGER NOT NULL DEFAULT 0,
  pushed_at       TIMESTAMPTZ,
  started_at      TIMESTAMPTZ,
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scheduler_jobs_status ON scheduler_jobs(status);
CREATE INDEX idx_scheduler_jobs_requirement ON scheduler_jobs(requirement_id);
