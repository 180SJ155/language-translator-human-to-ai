-- 0028: 需求 ↔ 原型 多对多关联（P6）
-- 一条需求可挂多个原型作为视觉/交互参考；一个原型也可被多条需求复用。

CREATE TABLE IF NOT EXISTS "requirement_prototypes" (
  "requirement_id" uuid NOT NULL REFERENCES "requirements"("id") ON DELETE CASCADE,
  "prototype_id"   uuid NOT NULL REFERENCES "prototypes"("id")   ON DELETE CASCADE,
  "created_at"     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("requirement_id", "prototype_id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'requirement_prototypes_req_proto_uq'
  ) THEN
    CREATE UNIQUE INDEX "requirement_prototypes_req_proto_uq"
      ON "requirement_prototypes" ("requirement_id", "prototype_id");
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'requirement_prototypes_proto_idx'
  ) THEN
    CREATE INDEX "requirement_prototypes_proto_idx"
      ON "requirement_prototypes" ("prototype_id");
  END IF;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
