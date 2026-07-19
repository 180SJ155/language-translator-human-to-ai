-- Migration: 源码级语义索引
-- 新增 code_chunks 表：把仓库源码按符号（函数/类/方法等）切块并向量化，
-- 供「代码问答」与「需求分析」做语义检索，替代纯 grep。

CREATE TABLE IF NOT EXISTS "code_chunks" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "analysis_id" uuid,
  "file_path" text NOT NULL,
  "language" text,
  "symbol_name" text,
  "symbol_kind" text,
  "start_line" integer DEFAULT 0 NOT NULL,
  "end_line" integer DEFAULT 0 NOT NULL,
  "chunk_text" text NOT NULL,
  "embedding" vector(1024),
  "model_version" text DEFAULT 'text-embedding-v3' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

DO $$ BEGIN
  ALTER TABLE "code_chunks" ADD CONSTRAINT "code_chunks_project_id_projects_id_fk"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "code_chunks" ADD CONSTRAINT "code_chunks_analysis_id_project_analyses_id_fk"
    FOREIGN KEY ("analysis_id") REFERENCES "project_analyses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS "code_chunks_project_id_idx" ON "code_chunks" ("project_id");
CREATE INDEX IF NOT EXISTS "code_chunks_analysis_id_idx" ON "code_chunks" ("analysis_id");
