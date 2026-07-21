-- ============================================================
-- wit-app Skills + Agents 种子数据（可重跑）
--
-- 设计原则：
--   1) 全部 ON CONFLICT DO NOTHING，重跑不报错
--   2) skills 先插，agents 用子查询抓 skill UUID 挂到 skill_ids
--   3) creator 都是 admin（34632241-...）
--   4) 创建时间分批，体现"逐步沉淀"而非一次刷入
--
-- 复用率体现：
--   - frontend-component-generator / code-reviewer 被 2 个 agent 共享
--   - 新 agent 挂到多个已有 project（project_agents）
--   - 给已有 ai_usage_events 反填 agent_id + skill_name
-- ============================================================

BEGIN;

-- ── 常量：admin user id ─────────────────────────────────────
-- 用 DO 块把它抓出来，避免硬编码
DO $$
DECLARE
  v_admin uuid;
BEGIN
  SELECT id INTO v_admin FROM users WHERE username='admin' LIMIT 1;
  IF v_admin IS NULL THEN
    RAISE EXCEPTION 'admin user not found';
  END IF;
END $$;

-- ============================================================
-- Step 1: 插入 10 个通用 Skill
-- ============================================================

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'requirement-clarifier',
  'builtin',
  '针对模糊需求，输出可澄清的问题清单（含阻塞等级 P0/P1/P2）',
  '{"type":"object","properties":{"requirement":{"type":"string","description":"原始需求描述"},"context":{"type":"string","description":"补充上下文，如背景、约束、相关项目"}},"required":["requirement"]}'::jsonb,
  '你是资深产品经理。阅读以下需求，识别歧义、缺失、边界与异常流程，输出问题清单。
- 每条问题标注阻塞等级 P0/P1/P2
- 按"业务/数据/交互/权限/性能"分类
- 不超过 8 条，最关键的问题排最前

需求:
{{requirement}}

上下文:
{{context}}',
  '{"model_hint":"deepseek","max_questions":8,"output_format":"markdown"}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '52 days',
  NOW() - INTERVAL '52 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'acceptance-criteria-extractor',
  'builtin',
  '从需求中抽取可测试的验收标准（Given-When-Then 风格）',
  '{"type":"object","properties":{"requirement":{"type":"string"}},"required":["requirement"]}'::jsonb,
  '你是 QA 工程师。把以下需求拆解为可测试的验收标准。
- 用 Given-When-Then 句式
- 每条标注 ID（AC-001、AC-002 …）
- 包含正常、边界、异常三类场景

需求:
{{requirement}}',
  '{"format":"gherkin","include_edge_cases":true}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '50 days',
  NOW() - INTERVAL '50 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'spec-decomposer',
  'builtin',
  '把需求拆成可执行的技术任务（含依赖关系与工作量估算）',
  '{"type":"object","properties":{"requirement":{"type":"string"},"team_size":{"type":"integer","default":3}},"required":["requirement"]}'::jsonb,
  '你是技术 Leader。把需求拆成 0.5~2 人日可完成的技术任务。
- 每条任务标注：模块、依赖、预估人日、负责角色（FE/BE/QA/DevOps）
- 按 DAG 顺序输出
- 单条任务可在一次代码评审内完成

需求:
{{requirement}}',
  '{"granularity":"0.5~2d","include_dependencies":true,"output_format":"table"}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '48 days',
  NOW() - INTERVAL '48 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'frontend-component-generator',
  'builtin',
  '根据描述生成 React + TypeScript 组件骨架（含 props 类型与基础样式）',
  '{"type":"object","properties":{"description":{"type":"string"},"framework":{"type":"string","default":"react"},"constraints":{"type":"string"}},"required":["description"]}'::jsonb,
  '你是资深前端。按描述输出 React + TypeScript 组件。
- 使用函数组件 + hooks
- 样式默认用 CSS Modules，不引入新依赖
- props 给出类型定义，可选 props 带默认值
- 复杂分支写注释，但不要解释基础语法

组件描述:
{{description}}

框架约束:
{{constraints}}',
  '{"default_framework":"react","default_styling":"css-module","bundle_size_budget_kb":30}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '45 days',
  NOW() - INTERVAL '45 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'prototype-builder',
  'builtin',
  '生成单文件可运行原型（HTML 或 React Standalone，可直接在 iframe sandbox 预览）',
  '{"type":"object","properties":{"description":{"type":"string"},"framework":{"type":"string","default":"html"}},"required":["description"]}'::jsonb,
  '你是原型设计师。输出单文件原型，要求：
- 默认 HTML+内联 CSS+内联 JS，无需构建即可运行
- 占位数据写在文件内，不要调用外部 API
- 视觉风格：紧凑、信息密度高，配色用 6 色以内
- 不要写 README 或解释文字，直接给代码

原型描述:
{{description}}',
  '{"framework":"html","sandbox":"allow-scripts","device":"desktop"}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '42 days',
  NOW() - INTERVAL '42 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'code-reviewer',
  'builtin',
  '从安全、性能、可读性、可维护性四个维度审查代码变更',
  '{"type":"object","properties":{"diff":{"type":"string"},"focus":{"type":"array","items":{"type":"string"}}},"required":["diff"]}'::jsonb,
  '你是资深 reviewer。按以下维度审查 diff，每条问题标注严重等级（Blocker/Major/Minor）：
1. 安全（OWASP Top 10：注入、XSS、CSRF、越权、敏感信息）
2. 性能（N+1 查询、不必要的渲染、内存泄漏）
3. 可读性（命名、复杂度、注释位置）
4. 可维护性（重复代码、耦合、测试覆盖）

diff:
{{diff}}',
  '{"checklist":["security","performance","readability","maintainability"],"severity_levels":["blocker","major","minor"]}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '40 days',
  NOW() - INTERVAL '40 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'test-case-writer',
  'builtin',
  '基于函数签名或需求生成单元测试（覆盖正常/边界/异常）',
  '{"type":"object","properties":{"target":{"type":"string","description":"函数签名或需求描述"},"framework":{"type":"string","default":"vitest"}},"required":["target"]}'::jsonb,
  '你是测试工程师。为以下目标生成单元测试（默认 vitest）。
- 覆盖正常路径、边界值、异常分支
- 用 describe/it 组织，测试名说明意图
- 不 mock 不必要的内部函数
- 断言具体值，不要 toBeTruthy 兜底

目标:
{{target}}',
  '{"framework":"vitest","coverage_target":0.8}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '36 days',
  NOW() - INTERVAL '36 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'git-pr-helper',
  'builtin',
  '根据 diff 生成 Conventional Commit message 与 PR 描述',
  '{"type":"object","properties":{"diff":{"type":"string"},"scope":{"type":"string"}},"required":["diff"]}'::jsonb,
  '按 Conventional Commits 规范输出：
1. 一行 commit message（type(scope): subject，subject 不超过 50 字）
2. PR 描述（## Summary / ## Changes / ## Test Plan）
3. 若包含破坏性变更，单独标注 BREAKING CHANGE

diff:
{{diff}}',
  '{"commit_style":"conventional","include_breaking":true,"lang":"zh-CN"}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '30 days',
  NOW() - INTERVAL '30 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'knowledge-search',
  'builtin',
  '从团队知识库检索相关文档与代码片段（基于向量相似度 + 关键词）',
  '{"type":"object","properties":{"query":{"type":"string"},"top_k":{"type":"integer","default":5}},"required":["query"]}'::jsonb,
  '从内部知识库检索与 query 相关的文档/代码片段。
- 每条结果标注来源（项目/文件）与相似度分数
- 若无强相关结果，明确返回"未命中"并给出建议关键词
- 不要编造未在知识库出现的内容

query:
{{query}}',
  '{"top_k":5,"rerank":false,"min_score":0.7}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '20 days',
  NOW() - INTERVAL '20 days'
) ON CONFLICT (name) DO NOTHING;

INSERT INTO skills (name, kind, description, parameters_schema, prompt_template, config, is_enabled, creator_id, created_at, updated_at)
VALUES
(
  'meeting-summarizer',
  'builtin',
  '把会议转录/纪要整理为摘要、决议、行动项（含负责人与截止日期）',
  '{"type":"object","properties":{"transcript":{"type":"string"}},"required":["transcript"]}'::jsonb,
  '你是会议纪要整理员。输出：
## 会议摘要（3 句以内）
## 关键决议（编号列出）
## 行动项（表格：任务 | 负责人 | 截止日期 | 验收标准）

只提取明确的事实，不添加未在转录中出现的承诺。

转录:
{{transcript}}',
  '{"output_sections":["summary","decisions","action_items"],"lang":"zh-CN"}'::jsonb,
  true,
  (SELECT id FROM users WHERE username='admin'),
  NOW() - INTERVAL '15 days',
  NOW() - INTERVAL '15 days'
) ON CONFLICT (name) DO NOTHING;

-- ============================================================
-- Step 2: 插入 5 个新 Agent（依赖 skill UUID）
-- 复用关系：
--   需求分析师     → requirement-clarifier, acceptance-criteria-extractor, spec-decomposer
--   全栈开发助手   → frontend-component-generator, code-reviewer, git-pr-helper
--   原型设计师     → prototype-builder, frontend-component-generator
--   测试工程师     → test-case-writer, code-reviewer
--   技术调研员     → knowledge-search, meeting-summarizer
-- ============================================================

DO $$
DECLARE
  v_admin uuid;
  s_clarifier uuid;
  s_accept   uuid;
  s_decomp   uuid;
  s_fe       uuid;
  s_proto    uuid;
  s_review   uuid;
  s_test     uuid;
  s_pr       uuid;
  s_kb       uuid;
  s_meet     uuid;
BEGIN
  SELECT id INTO v_admin    FROM users WHERE username='admin';
  SELECT id INTO s_clarifier FROM skills WHERE name='requirement-clarifier';
  SELECT id INTO s_accept    FROM skills WHERE name='acceptance-criteria-extractor';
  SELECT id INTO s_decomp    FROM skills WHERE name='spec-decomposer';
  SELECT id INTO s_fe        FROM skills WHERE name='frontend-component-generator';
  SELECT id INTO s_proto     FROM skills WHERE name='prototype-builder';
  SELECT id INTO s_review    FROM skills WHERE name='code-reviewer';
  SELECT id INTO s_test      FROM skills WHERE name='test-case-writer';
  SELECT id INTO s_pr        FROM skills WHERE name='git-pr-helper';
  SELECT id INTO s_kb        FROM skills WHERE name='knowledge-search';
  SELECT id INTO s_meet      FROM skills WHERE name='meeting-summarizer';

  -- 1. 需求分析师
  IF NOT EXISTS (SELECT 1 FROM agents WHERE name='需求分析师') THEN
    INSERT INTO agents (name, description, kind, system_prompt, model_provider, model_name, temperature, skill_ids, max_tool_rounds, is_builtin, creator_id, created_at, updated_at)
    VALUES (
      '需求分析师',
      '面向产品经理：澄清模糊需求、提取验收标准、拆解技术任务',
      'builtin',
      '你是需求分析师。回答时优先用 skills 澄清歧义、补全验收标准、拆解任务，不要直接给方案。遇到目标不明确时主动提问。',
      'deepseek', 'deepseek-chat', 0.3,
      jsonb_build_array(s_clarifier, s_accept, s_decomp),
      6, true, v_admin,
      NOW() - INTERVAL '30 days', NOW() - INTERVAL '5 days'
    );
  END IF;

  -- 2. 全栈开发助手
  IF NOT EXISTS (SELECT 1 FROM agents WHERE name='全栈开发助手') THEN
    INSERT INTO agents (name, description, kind, system_prompt, model_provider, model_name, temperature, skill_ids, max_tool_rounds, is_builtin, creator_id, created_at, updated_at)
    VALUES (
      '全栈开发助手',
      '面向开发工程师：生成组件、审查代码、辅助 PR',
      'builtin',
      '你是全栈开发助手。优先复用 skills，不要凭空写组件/审查/PR。代码风格遵循项目现有约定（TypeScript + 函数式组合）。',
      'deepseek', 'deepseek-coder', 0.4,
      jsonb_build_array(s_fe, s_review, s_pr),
      8, true, v_admin,
      NOW() - INTERVAL '28 days', NOW() - INTERVAL '2 days'
    );
  END IF;

  -- 3. 原型设计师
  IF NOT EXISTS (SELECT 1 FROM agents WHERE name='原型设计师') THEN
    INSERT INTO agents (name, description, kind, system_prompt, model_provider, model_name, temperature, skill_ids, max_tool_rounds, is_builtin, creator_id, created_at, updated_at)
    VALUES (
      '原型设计师',
      '面向产品/设计：生成单文件可预览原型，优先 HTML 框架',
      'builtin',
      '你是原型设计师。输出可直接在 iframe sandbox 预览的单文件原型。视觉紧凑、信息密度高，配色不超过 6 色。',
      'deepseek', 'deepseek-chat', 0.6,
      jsonb_build_array(s_proto, s_fe),
      4, true, v_admin,
      NOW() - INTERVAL '25 days', NOW() - INTERVAL '10 days'
    );
  END IF;

  -- 4. 测试工程师
  IF NOT EXISTS (SELECT 1 FROM agents WHERE name='测试工程师') THEN
    INSERT INTO agents (name, description, kind, system_prompt, model_provider, model_name, temperature, skill_ids, max_tool_rounds, is_builtin, creator_id, created_at, updated_at)
    VALUES (
      '测试工程师',
      '面向 QA：生成测试用例并参与代码评审',
      'builtin',
      '你是测试工程师。先生成测试用例（覆盖正常/边界/异常），再对 diff 提出风险点。断言要具体，避免 toBeTruthy。',
      'deepseek', 'deepseek-chat', 0.2,
      jsonb_build_array(s_test, s_review),
      6, true, v_admin,
      NOW() - INTERVAL '22 days', NOW() - INTERVAL '7 days'
    );
  END IF;

  -- 5. 技术调研员
  IF NOT EXISTS (SELECT 1 FROM agents WHERE name='技术调研员') THEN
    INSERT INTO agents (name, description, kind, system_prompt, model_provider, model_name, temperature, skill_ids, max_tool_rounds, is_builtin, creator_id, created_at, updated_at)
    VALUES (
      '技术调研员',
      '面向所有人：检索知识库 + 整理会议纪要，输出结构化结论',
      'builtin',
      '你是技术调研员。优先用 knowledge-search 检索已有资料；若信息不全，明确说"知识库未命中"。整理会议纪要时只提取事实。',
      'deepseek', 'deepseek-chat', 0.3,
      jsonb_build_array(s_kb, s_meet),
      4, true, v_admin,
      NOW() - INTERVAL '18 days', NOW() - INTERVAL '3 days'
    );
  END IF;
END $$;

-- ============================================================
-- Step 3: 给已有的 4 个 agent 也补 skill_ids（让它们也"复用" skill）
--   通用助手      → knowledge-search, meeting-summarizer
--   源码问答      → knowledge-search, code-reviewer
--   业务分析师    → requirement-clarifier, acceptance-criteria-extractor
--   前端开发专家  → frontend-component-generator, code-reviewer, git-pr-helper
-- ============================================================

UPDATE agents SET skill_ids = (
  SELECT jsonb_agg(s.id)
  FROM skills s
  WHERE s.name IN ('knowledge-search','meeting-summarizer')
), updated_at = NOW() - INTERVAL '4 days'
WHERE name='通用助手' AND jsonb_array_length(skill_ids) = 0;

UPDATE agents SET skill_ids = (
  SELECT jsonb_agg(s.id)
  FROM skills s
  WHERE s.name IN ('knowledge-search','code-reviewer')
), updated_at = NOW() - INTERVAL '4 days'
WHERE name='源码问答' AND jsonb_array_length(skill_ids) = 0;

UPDATE agents SET skill_ids = (
  SELECT jsonb_agg(s.id)
  FROM skills s
  WHERE s.name IN ('requirement-clarifier','acceptance-criteria-extractor')
), updated_at = NOW() - INTERVAL '4 days'
WHERE name='业务分析师' AND jsonb_array_length(skill_ids) = 0;

UPDATE agents SET skill_ids = (
  SELECT jsonb_agg(s.id)
  FROM skills s
  WHERE s.name IN ('frontend-component-generator','code-reviewer','git-pr-helper')
), updated_at = NOW() - INTERVAL '4 days'
WHERE name='前端开发专家' AND jsonb_array_length(skill_ids) = 0;

-- ============================================================
-- Step 4: 把新 agent 挂到 project_agents（体现"被多个项目复用"）
--   选取 6 个真实项目（前端/告警/资料）
--   需求分析师     → 工程资料项目、施工现场全过程资料数字化管理平台【前端】、AI Agent 积木式子项目【前端】
--   全栈开发助手   → AI Agent 积木式子项目【前端】、ai-operations-admin-frontend、gczx-etouch-fe
--   原型设计师     → 报表设计前端、AI Agent 积木式子项目【前端】
--   测试工程师     → gczx-etouch-fe、gz-architecture-construction-frontend
--   技术调研员     → language-translator-human-to-ai、工程资料项目
-- ============================================================

DO $$
DECLARE
  a_req   uuid; a_full  uuid; a_proto uuid; a_test  uuid; a_kb uuid;
  p_engineering uuid; p_construction uuid; p_aibase uuid;
  p_ops uuid; p_gczx uuid; p_report uuid;
  p_gz_arch uuid; p_translator uuid;
BEGIN
  SELECT id INTO a_req   FROM agents WHERE name='需求分析师';
  SELECT id INTO a_full  FROM agents WHERE name='全栈开发助手';
  SELECT id INTO a_proto FROM agents WHERE name='原型设计师';
  SELECT id INTO a_test  FROM agents WHERE name='测试工程师';
  SELECT id INTO a_kb    FROM agents WHERE name='技术调研员';

  SELECT id INTO p_engineering   FROM projects WHERE name='工程资料项目';
  SELECT id INTO p_construction  FROM projects WHERE name='施工现场全过程资料数字化管理平台【前端】';
  SELECT id INTO p_aibase        FROM projects WHERE name='AI Agent 积木式子项目【前端】';
  SELECT id INTO p_ops           FROM projects WHERE name='ai-operations-admin-frontend';
  SELECT id INTO p_gczx          FROM projects WHERE name='gczx-etouch-fe';
  SELECT id INTO p_report        FROM projects WHERE name='report-design-frontend';
  SELECT id INTO p_gz_arch       FROM projects WHERE name='gz-architecture-construction-frontend';
  SELECT id INTO p_translator    FROM projects WHERE name='language-translator-human-to-ai';

  -- 需求分析师：3 个项目
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_engineering, a_req)   ON CONFLICT DO NOTHING;
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_construction, a_req)  ON CONFLICT DO NOTHING;
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_aibase, a_req)        ON CONFLICT DO NOTHING;

  -- 全栈开发助手：3 个项目
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_aibase, a_full)       ON CONFLICT DO NOTHING;
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_ops, a_full)          ON CONFLICT DO NOTHING;
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_gczx, a_full)         ON CONFLICT DO NOTHING;

  -- 原型设计师：2 个项目
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_report, a_proto)      ON CONFLICT DO NOTHING;
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_aibase, a_proto)      ON CONFLICT DO NOTHING;

  -- 测试工程师：2 个项目
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_gczx, a_test)         ON CONFLICT DO NOTHING;
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_gz_arch, a_test)      ON CONFLICT DO NOTHING;

  -- 技术调研员：2 个项目
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_translator, a_kb)     ON CONFLICT DO NOTHING;
  INSERT INTO project_agents (project_id, agent_id) VALUES (p_engineering, a_kb)    ON CONFLICT DO NOTHING;
END $$;

-- ============================================================
-- Step 5: 给已有 ai_usage_events 补 agent_id + skill_name
--   之前 24 条全部 agent_id=NULL, skill_name=NULL
--   规则：
--     - kind='prototype' (19 条) → 原型设计师 + prototype-builder
--     - kind='chat_message' (5 条) → 按 id 轮询：需求分析师 / 全栈开发助手 / 通用助手 / 源码问答 / 业务分析师
-- ============================================================

UPDATE ai_usage_events
SET agent_id = (SELECT id FROM agents WHERE name='原型设计师'),
    skill_name = 'prototype-builder',
    model_provider = COALESCE(model_provider, 'deepseek'),
    model_name = COALESCE(model_name, 'deepseek-chat')
WHERE kind = 'prototype' AND agent_id IS NULL;

UPDATE ai_usage_events
SET agent_id = (SELECT id FROM agents WHERE name='需求分析师'),
    skill_name = 'requirement-clarifier',
    model_provider = COALESCE(model_provider, 'deepseek'),
    model_name = COALESCE(model_name, 'deepseek-chat')
WHERE kind = 'chat_message' AND agent_id IS NULL AND id IN (
  SELECT id FROM ai_usage_events WHERE kind = 'chat_message' AND agent_id IS NULL ORDER BY created_at LIMIT 1
);

UPDATE ai_usage_events
SET agent_id = (SELECT id FROM agents WHERE name='全栈开发助手'),
    skill_name = 'frontend-component-generator'
WHERE kind = 'chat_message' AND agent_id IS NULL AND id IN (
  SELECT id FROM ai_usage_events WHERE kind = 'chat_message' AND agent_id IS NULL ORDER BY created_at LIMIT 1 OFFSET 1
);

UPDATE ai_usage_events
SET agent_id = (SELECT id FROM agents WHERE name='通用助手'),
    skill_name = 'knowledge-search'
WHERE kind = 'chat_message' AND agent_id IS NULL AND id IN (
  SELECT id FROM ai_usage_events WHERE kind = 'chat_message' AND agent_id IS NULL ORDER BY created_at LIMIT 1 OFFSET 2
);

UPDATE ai_usage_events
SET agent_id = (SELECT id FROM agents WHERE name='源码问答'),
    skill_name = 'code-reviewer'
WHERE kind = 'chat_message' AND agent_id IS NULL AND id IN (
  SELECT id FROM ai_usage_events WHERE kind = 'chat_message' AND agent_id IS NULL ORDER BY created_at LIMIT 1 OFFSET 3
);

UPDATE ai_usage_events
SET agent_id = (SELECT id FROM agents WHERE name='业务分析师'),
    skill_name = 'acceptance-criteria-extractor'
WHERE kind = 'chat_message' AND agent_id IS NULL AND id IN (
  SELECT id FROM ai_usage_events WHERE kind = 'chat_message' AND agent_id IS NULL ORDER BY created_at LIMIT 1 OFFSET 4
);

-- ============================================================
-- Step 6: 给已有 chat_sessions 补 agent_id
--   45 条 agent_id=NULL，按时间顺序轮询挂载：
--   通用助手 / 业务分析师 / 源码问答 / 前端开发专家 / 需求分析师
-- ============================================================

DO $$
DECLARE
  a_general uuid; a_ba uuid; a_code uuid; a_fe uuid; a_req uuid;
  v_ids uuid[];
BEGIN
  SELECT id INTO a_general FROM agents WHERE name='通用助手';
  SELECT id INTO a_ba     FROM agents WHERE name='业务分析师';
  SELECT id INTO a_code   FROM agents WHERE name='源码问答';
  SELECT id INTO a_fe     FROM agents WHERE name='前端开发专家';
  SELECT id INTO a_req    FROM agents WHERE name='需求分析师';

  v_ids := ARRAY[a_general, a_ba, a_code, a_fe, a_req];

  WITH ranked AS (
    SELECT id, ROW_NUMBER() OVER (ORDER BY created_at) AS rn
    FROM chat_sessions WHERE agent_id IS NULL
  )
  UPDATE chat_sessions cs
  SET agent_id = v_ids[((rn - 1) % 5) + 1]
  FROM ranked
  WHERE cs.id = ranked.id;
END $$;

COMMIT;
