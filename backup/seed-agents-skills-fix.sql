-- 修复：3 个旧 agent 的 skill_ids 是旧 schema 的字符串数组（'code_search' 等），
-- 与新 skills 表不对应，导致 JOIN 查不出复用关系。
-- 强制覆盖为真实存在的 skill UUID。

BEGIN;

UPDATE agents SET skill_ids = (
  SELECT jsonb_agg(s.id) FROM skills s
  WHERE s.name IN ('knowledge-search','code-reviewer')
), updated_at = NOW() - INTERVAL '4 days'
WHERE name='源码问答';

UPDATE agents SET skill_ids = (
  SELECT jsonb_agg(s.id) FROM skills s
  WHERE s.name IN ('requirement-clarifier','acceptance-criteria-extractor')
), updated_at = NOW() - INTERVAL '4 days'
WHERE name='业务分析师';

UPDATE agents SET skill_ids = (
  SELECT jsonb_agg(s.id) FROM skills s
  WHERE s.name IN ('frontend-component-generator','code-reviewer','git-pr-helper')
), updated_at = NOW() - INTERVAL '4 days'
WHERE name='前端开发专家';

COMMIT;
