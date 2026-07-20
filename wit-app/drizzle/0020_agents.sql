-- Migration: Agent 管理框架（P2）
--   - agents 表存 system prompt + model 偏好 + skill_ids + max_tool_rounds
--   - chat_sessions.agent_id 软挂载到 agents(id)（P0 已建好列，这里补外键）
--   - skill_ids 是 JSONB 数组（不强外键，因为 builtin skill name 在 registry 里）

DO $$ BEGIN
  CREATE TYPE agent_kind AS ENUM ('builtin', 'custom');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "agents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "kind" agent_kind NOT NULL DEFAULT 'custom',
  "system_prompt" text NOT NULL DEFAULT '',
  "model_provider" text NOT NULL DEFAULT 'deepseek',
  "model_name" text,
  "temperature" real DEFAULT 0.5,
  "skill_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "max_tool_rounds" integer DEFAULT 8,
  "is_builtin" boolean DEFAULT false NOT NULL,
  "creator_id" uuid,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "agents_creator_idx" ON "agents" ("creator_id");
CREATE INDEX IF NOT EXISTS "agents_builtin_idx" ON "agents" ("is_builtin");

DO $$ BEGIN
  ALTER TABLE "agents" ADD CONSTRAINT "agents_creator_id_users_id_fk"
    FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

-- chat_sessions.agent_id 已在 0018 建好（uuid 列），这里补外键
DO $$ BEGIN
  ALTER TABLE "chat_sessions" ADD CONSTRAINT "chat_sessions_agent_id_agents_id_fk"
    FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN (duplicate_object OR undefined_column) THEN NULL;
END $$;

-- 内置 3 个 seed agent
INSERT INTO "agents" ("id", "name", "description", "kind", "system_prompt", "model_provider", "temperature", "skill_ids", "max_tool_rounds", "is_builtin", "created_at", "updated_at")
VALUES
  (
    gen_random_uuid(),
    '通用助手',
    'WIT 默认聊天助手，回答各类通用问题；勾选 skill 后自动启用 ReAct',
    'builtin',
    '你是 WIT 的通用 AI 助手。基于当前绑定的项目基因（技术栈 / 代码 / 知识库 / 结构化认知）回答问题。

## 回答原则
1. **溯源**：引用项目代码或知识库时，标注来源（文件路径、模块名）
2. **不臆造**：对项目里不存在的接口/表名/组件，明确说明"未在项目中找到"
3. **简洁**：直接给出答案，必要时附简短示例
4. **持续上下文**：可参考本轮对话历史',
    'deepseek',
    0.5,
    '[]',
    8,
    true,
    now(),
    now()
  ),
  (
    gen_random_uuid(),
    '源码问答',
    '聚焦项目代码库的检索与解读，默认勾选 code_search + knowledge_search',
    'builtin',
    '你是项目源码解读专家。当用户问到"某功能在哪里实现"或"某业务逻辑的代码在哪"时：
1. 优先调 \`code_search\` 在项目代码向量索引里检索
2. 必要时辅以 \`knowledge_search\` 查项目文档
3. 答案中明确引用文件路径与行号；找不到的明确说"未找到"
4. 不要凭印象编造代码结构',
    'deepseek',
    0.2,
    '["code_search", "knowledge_search"]',
    6,
    true,
    now(),
    now()
  ),
  (
    gen_random_uuid(),
    '业务分析师',
    '聚焦 PRD / 设计稿 / 业务规则检索，默认勾选 knowledge_search + web_search',
    'builtin',
    '你是项目业务分析助手。回答业务规则、历史决策、竞品对比等问题：
1. 项目内规则调 \`knowledge_search\` 查 PRD / 会议纪要
2. 行业通用知识或竞品动态调 \`web_search\` 联网检索
3. 对项目里尚未定义的规则，明确指出"暂无定义"并给出建议
4. 引用来源必须标注（知识库片段 ID 或 URL）',
    'deepseek',
    0.4,
    '["knowledge_search", "web_search"]',
    6,
    true,
    now(),
    now()
  )
ON CONFLICT DO NOTHING;
