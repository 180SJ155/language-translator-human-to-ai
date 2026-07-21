-- Migration: prototype_versions
--   - 给每个 prototype 保留源码版本链，支持编辑模式下的历史回看 + 回滚
--   - change_type: initial（首次生成）/ revise（AI 按指令改）/ manual（手改 source）/ rollback（回滚）

DO $$ BEGIN
  CREATE TYPE "prototype_version_change_type" AS ENUM('initial', 'revise', 'manual', 'rollback');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "prototype_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "prototype_id" uuid NOT NULL REFERENCES "prototypes"("id") ON DELETE CASCADE,
  "source" text DEFAULT '' NOT NULL,
  "version" integer NOT NULL,
  "instruction" text,
  "selected_element" jsonb,
  "change_type" "prototype_version_change_type" DEFAULT 'revise' NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "prototype_versions_proto_idx"
  ON "prototype_versions" ("prototype_id");
CREATE INDEX IF NOT EXISTS "prototype_versions_proto_ver_idx"
  ON "prototype_versions" ("prototype_id", "version");

-- 回填：把已有 source 非空的 prototype 写一条 initial 快照
INSERT INTO "prototype_versions" ("prototype_id", "source", "version", "change_type")
SELECT "id", "source", "version", 'initial'
FROM "prototypes"
WHERE "source" IS NOT NULL AND "source" <> '' AND "version" IS NOT NULL
ON CONFLICT DO NOTHING;
