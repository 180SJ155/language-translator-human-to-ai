-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- Knowledge source type enum
DO $$ BEGIN
  CREATE TYPE "public"."knowledge_source_type" AS ENUM(
    'code_pattern', 'business_rule', 'api_doc', 'decision',
    'requirement_doc', 'prototype', 'design_spec', 'manual'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Embedding status enum
DO $$ BEGIN
  CREATE TYPE "public"."embedding_status" AS ENUM('pending', 'done', 'error');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Knowledge entries table
CREATE TABLE IF NOT EXISTS "knowledge_entries" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "content" text NOT NULL,
  "source_type" "knowledge_source_type" NOT NULL,
  "source_ref" text,
  "metadata" jsonb DEFAULT '{}'::jsonb,
  "embedding_status" "embedding_status" DEFAULT 'pending' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- Knowledge embeddings table (vector chunks)
CREATE TABLE IF NOT EXISTS "knowledge_embeddings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "entry_id" uuid NOT NULL REFERENCES "knowledge_entries"("id") ON DELETE CASCADE,
  "chunk_index" integer DEFAULT 0 NOT NULL,
  "chunk_text" text NOT NULL,
  "embedding" vector(1024),
  "model_version" text DEFAULT 'text-embedding-v3' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- Indexes
CREATE INDEX IF NOT EXISTS "ke_entry_id_idx" ON "knowledge_embeddings" ("entry_id");
CREATE INDEX IF NOT EXISTS "ke_project_idx" ON "knowledge_entries" ("project_id");
CREATE INDEX IF NOT EXISTS "ke_source_type_idx" ON "knowledge_entries" ("source_type");
