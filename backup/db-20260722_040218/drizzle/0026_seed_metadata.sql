-- Migration: 为 requirements / outputs / tasks 增加 metadata jsonb 列
--   - 用于脚本化数据导入的幂等控制（metadata.seed = 'xxx'）
--   - 默认 '{}' 与 chat_sessions.metadata 对齐

ALTER TABLE "requirements"
  ADD COLUMN IF NOT EXISTS "metadata" jsonb NOT NULL DEFAULT '{}';

ALTER TABLE "outputs"
  ADD COLUMN IF NOT EXISTS "metadata" jsonb NOT NULL DEFAULT '{}';

ALTER TABLE "tasks"
  ADD COLUMN IF NOT EXISTS "metadata" jsonb NOT NULL DEFAULT '{}';
