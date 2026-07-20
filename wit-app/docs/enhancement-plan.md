# wit-app 增强：聊天助手 / Skill / Agent / MCP / 原型预览 / 产出度量 全套架构

> 文档创建日期：2026-07-20
> 状态：规划中，待评审；评审通过后启动 P0
> 配套交互原型：`prototypes/wit-app-enhancement-prototype.html`（含 `/metrics` KPI 中心）

## 目标

把 wit-app 从"需求流水线工具"升级为**通用 AI 协作平台**：可自由对话、联网检索、配置化 Agent/Skill、生成可视化原型并在线预览、按项目复用 AI 资产，并**量化 AI 的投入产出**——回答"烧了多少 Token 换来了什么、哪些环节挂上了 AI、AI 产出被人工纠正了多少"。

---

## 问题诊断

当前 wit-app 的 AI 能力被**绑死在需求流水线上**（analyze → clarify → compile → consistency）：

1. **聊天入口割裂**：`/api/requirements/[id]/chat` 与 `/api/projects/[id]/repo-analysis/chat` 互不相通；`conversations` 表强耦合 `requirementId`，无独立会话实体
2. **项目级 chat 不入库**：项目代码问答 tab 的对话仅存在于前端 state，刷新即丢
3. **Agent 不可配置**：`src/lib/repo/agent.ts` 里只有一个硬编码 4 工具的 ReAct Agent，无插件机制
4. **没有 Skill/Agent/MCP 管理**：数据库无 `agents/skills/mcps` 表，运行时无注册表
5. **没有联网能力**：所有"调研"依赖本地仓库 + 知识库，AI 无法回答互联网上的最新信息
6. **没有可视化原型**：现有"原型"指 BDD 确认单 + Cursor 指令文本，没有可交互 UI 原型
7. **项目作为配置容器完全空白**：项目可挂载仓库/知识库/代码索引，但**不能挂载** Agent/Skill/MCP
8. **没有产出度量**：不知道每万 Token 产出了多少有效代码/需求，不知道哪些环节挂上了 AI，不知道 AI 产出被人工纠正了多少；运营和团队负责人无法判断"AI 到底值不值"

---

## 已确认的关键决策

1. **范围**：全套架构分阶段落地（P0 → P4），每阶段可独立交付
2. **原型预览形态**：HTML/React 单文件 + iframe sandbox（类 v0/bolt.new 轻量版）
3. **Web Search**：先做内置 Skill（调 Tavily/Serper API），P4 再迁移为 MCP server
4. **Claude 调用链路保持现状**：wit-app 继续走 DeepSeek/Qwen（OpenAI SDK 兼容），不引入 Anthropic SDK；Claude CLI 仍由独立 scheduler 进程调用

---

## 整体架构

```
┌────────────── 前端 (Next.js 16 App Router) ──────────────────┐
│ /chat  /projects/[id](tab)  /agents  /skills  /mcps  /preview│
│ /metrics (Token/产出比 · AI 覆盖率 · 纠正率)                 │
│ ChatContainer(解耦)  AgentSwitcher  SkillToggle  PrototypePreview│
│ KpiOverview  KpiTrendChart  CoverageMatrix  AdoptionTable   │
└──────┬───────────────────────────────────────┬──────────────┘
       │ SSE (Web Streams)                      │ REST/JSON
┌──────▼───────────────────────────────────────▼──────────────┐
│ /api/chat/sessions/[id]/messages (SSE)                       │
│ /api/agents  /api/skills  /api/mcps  /api/prototypes         │
│ /api/metrics/overview  /api/metrics/trends  /api/metrics/coverage│
│                                                              │
│  ┌────────────┐  ┌──────────┐  ┌──────────────────────────┐ │
│  │ChatContext │─▶│BaseAgent │─▶│ BaseSkill Registry       │ │
│  │Builder     │  │(ReAct)   │  │ (web/knowledge/code +    │ │
│  │(复用 buildReq│  └────┬─────┘  │  MCP adapters @ P4)     │ │
│  │Context)    │       │         └────────────┬─────────────┘ │
│  └─────┬──────┘       │                      │               │
│        ▼              ▼                      ▼               │
│  providers.ts: getTextClient/getVisionClient/getEmbeddingClient│
│  (DeepSeek/Qwen，OpenAI 兼容；不引 Anthropic)                 │
│                                                              │
│  BullMQ: chat-queue / prototype-queue                        │
│  trackUsage() → ai_usage_events（埋点：每次 LLM 调用落库）   │
└──────────────────────────────┬───────────────────────────────┘
                               ▼
┌──────────── PostgreSQL + pgvector ───────────────────────────┐
│ chat_sessions  chat_messages  agents  skills  mcps  prototypes│
│ project_agents  project_skills  project_mcps                 │
│ ai_usage_events  ai_kpi_daily  ai_stage_overrides (P5 新增)  │
│ + 复用 conversations/code_chunks/knowledge_entries/project_analyses│
└──────────────────────────────────────────────────────────────┘
```

### 阶段依赖

```
P0 (通用 chat) ─▶ P1 (Skill 框架 + web_search) ─▶ P2 (Agent 管理)
                                                       │
                                                       ▼
                                       P3 (原型生成 + 预览)
                                                       │
                                                       ▼
                                       P4 (MCP + 多项目挂载)
                                                       │
                                                       ▼
                                       P5 (AI 产出度量 KPI)
（P5 可在 P0 完成后随时介入，不强制等待 P4）
```

---

## P0 — 通用聊天助手（独立会话 + 流式 SSE）

**目标**：建立独立于 `requirement` 的会话实体，提供 `/chat` 顶层页面 + 流式 SSE，把 ChatContainer 从 `requirementId` 解耦。

### 数据库（`drizzle/0018_chat_sessions.sql`，必须手工补 `drizzle/meta/_journal.json`）

- `chat_sessions`：`id, title, user_id(FK), project_id(FK cascade), requirement_id(FK cascade), agent_id(暂不外键,P2补), visibility(private|shared), metadata(jsonb), last_message_at, created_at, updated_at`；索引 `(user_id)`、`(project_id)`
- `chat_messages`：`id, session_id(FK cascade), role(user|assistant|tool|system), content, tool_calls(jsonb), attachments(jsonb), tokens_in, tokens_out, error, created_at`；索引 `(session_id, created_at)`

### 后端 API（新建 `src/app/api/chat/sessions/`）

- `GET /api/chat/sessions?projectId=...` 列表
- `POST /api/chat/sessions` 新建（可同时绑 projectId）
- `GET/PATCH/DELETE /api/chat/sessions/[id]`
- `POST /api/chat/sessions/[id]/messages` SSE 流式（仿 `src/app/api/projects/[id]/repo-analysis/chat/route.ts:63-100`）
- `POST /api/chat/sessions/[id]/stop` 中断

### 前端

- 新建 `src/app/chat/page.tsx` 与 `src/app/chat/[sessionId]/page.tsx`
- 改造 `src/components/chat/chat-container.tsx`：`requirementId: string` → `attachmentScope?: {type:'requirement'|'project'|'global'; id?: string}`
- 同步改 `src/components/chat/chat-input.tsx` 的上传分支
- `src/app/projects/[id]/page.tsx` 的 `chat` tab 保留，顶部加"打开完整对话"链接

### 核心运行时

- 新建 `src/lib/chat/context.ts`：`buildChatContext(opts)` 包一层调用 `src/lib/requirements/context.ts:53-144` 的 `buildRequirementContext()`，把 codeContext/knowledgeContext/analysisReportText 拼成 systemPromptSections 数组返回。**不复制检索逻辑**。
- 新建 `src/lib/chat/runner.ts`：`runChat(opts) → AsyncGenerator<ChatEvent>`，事件类型 `{token, tool_call, tool_result, done, error}`。流程：写 user 消息 → 拉历史（按 8000 token 裁剪）→ 拼 system → 调 `getTextClient().chat.completions.create({stream:true})` → token 增量 yield → 写 assistant 消息 → 更新 `last_message_at` 与首条会话 title。

### 复用现有代码

- `src/lib/ai/providers.ts:70` `getTextClient()` — 唯一模型入口
- `src/lib/requirements/context.ts:53-144` `buildRequirementContext()` — context 构建器直接调用
- `src/app/api/projects/[id]/repo-analysis/chat/route.ts:63-100` — SSE ReadableStream 模板
- `src/components/chat/chat-container.tsx` / `chat-message.tsx` — UI 直接复用

### 验收

- `/chat` 创建会话发"你好"，能收到流式回复，刷新页面历史仍在
- `/projects/[id]` 顶部按钮跳 `/chat?projectId=...`，AI 回答能引用项目代码/知识库（验证 buildChatContext 注入）
- 原 `repo-analysis/chat` 代码问答 tab 不受影响

### 风险

- `conversations` 与 `chat_sessions` 双轨：明确边界，前者仅供需求 clarify 流程，**不做数据迁移**
- 附件归属：原 `requirementAttachments` 强绑 requirement；P0 暂用 `chat_messages.attachments` JSON 内联，P3 再考虑独立表

---

## P1 — Skill 框架 + 内置 web_search / knowledge_search / code_search

**目标**：抽象 `BaseSkill` + 注册表，内置 3 个 skill，把工具调用接入 chat SSE。

### 数据库（`drizzle/0019_skills.sql`）

- `skills`：`id, name(unique), kind(builtin|prompt|remote), description, parameters_schema(jsonb), prompt_template, config(jsonb: timeoutMs/maxResults/provider), is_enabled, creator_id, created_at, updated_at`
- `chat_sessions.metadata` 约定默认 `{skillIds:[], contextMode:'auto'}`，不改 schema

### 后端 API（新建 `src/app/api/skills/`）

- `GET/POST /api/skills`，`GET/PATCH/DELETE /api/skills/[id]`（builtin 禁止删）
- `POST /api/skills/[id]/test` 调试

### 前端

- 新建 `src/app/chat/skills-panel.tsx`：聊天侧栏的 skill 开关面板
- `src/components/chat/chat-input.tsx`：输入框上方显示激活 skill 徽章

### 核心运行时

- 新建 `src/lib/skills/base.ts`：`BaseSkill { name, description, parameters(JSON Schema), execute(args, ctx) → Promise<string> }`，刻意与 MCP tool 兼容
- 新建 `src/lib/skills/registry.ts`：`registerSkill/getSkill/listBuiltinSkills`
- 新建 `src/lib/skills/builtin/web-search.ts`：调 `https://api.tavily.com/search`（环境变量 `TAVILY_API_KEY`），返回带 URL+摘要的多条结果
- 新建 `src/lib/skills/builtin/knowledge-search.ts`：包一层 `src/lib/knowledge/retriever.ts:117` `searchKnowledge()`
- 新建 `src/lib/skills/builtin/code-search.ts`：包一层 `src/lib/repo/code-search.ts` `searchCode()`
- 改造 `runChat`：当 `session.metadata.skillIds.length > 0` 切到 ReAct 循环，直接搬入 `src/lib/repo/agent.ts:254-424` 的循环结构，把 TOOLS 替换为 registry 解析出的列表，executeTool 替换为 `skill.execute()`

### 复用现有代码

- `src/lib/repo/agent.ts:23-110` — TOOLS 数组作为 BaseSkill 蓝本
- `src/lib/repo/agent.ts:254-424` `runAgent()` — ReAct 主循环直接搬入
- `src/lib/knowledge/retriever.ts:117` `searchKnowledge()`
- `src/lib/repo/code-search.ts` `searchCode()`

### 验收

- chat 激活 `web_search`，问"Next.js 16 有哪些新特性"，AI 能引用最新 URL
- 激活 `knowledge_search` 在已建知识库项目提问，溯源标签 `[知识库]` 正常显示
- 激活 `code_search` 在已建源码索引项目提问，AI 能引用文件路径

### 风险

- Tavily vs Serper：先做 Tavily（对 LLM 友好），`config.provider` 留切换
- token 膨胀：execute 返回字符串 > 4000 字符截断
- 后续迁移 MCP：BaseSkill 接口已与 MCP tool 对齐，P4 把 execute 替换为 MCP 调用即可，调用方零改动

---

## P2 — Agent 管理框架（systemPrompt + skills 打包）

**目标**：把 systemPrompt + 模型偏好 + 激活 skills 打包成可命名"Agent"，CRUD UI + chat 顶部切换器。

### 数据库（`drizzle/0020_agents.sql`）

- `agents`：`id, name, description, system_prompt, model_provider(deepseek|ryc), model_name, temperature, skill_ids(jsonb), max_tool_rounds(default 8), is_builtin, creator_id, created_at, updated_at`
- 补外键：`chat_sessions.agent_id` REFERENCES `agents(id)` ON DELETE set null + 索引

### 后端 API（新建 `src/app/api/agents/`）

- `GET/POST /api/agents`，`GET/PATCH/DELETE /api/agents/[id]`，`POST /api/agents/[id]/duplicate`

### 前端

- 新建 `src/app/agents/page.tsx` 列表 + `src/app/agents/[id]/page.tsx` 编辑器（左 systemPrompt 编辑器，右 skill 多选）
- 新建 `src/components/chat/agent-switcher.tsx`：顶部下拉，切换后写 `session.agent_id`

### 核心运行时

- `src/lib/chat/runner.ts` 升级：加载 `agent.skill_ids` → 解析为 BaseSkill[] → 用 `agent.system_prompt` + `buildChatContext()` 拼最终 system → skills.length>0 走 ReAct，否则纯流式 chat
- `src/lib/ai/prompts.ts` 新增 `chatSystemPrompt({agentName, agentSystemPrompt, context})`
- Seed 3 个内置 Agent：通用助手 / 源码问答（继承 `src/lib/repo/agent.ts:284-308` 的 prompt）/ 业务分析

### 验收

- 创建 "我的研究助手"（system prompt + 勾 web_search），切到它发问，行为符合 prompt
- 内置 "源码问答" agent 行为与现有 `/projects/[id]` chat tab 一致
- 切换 agent 不丢历史

### 风险

- system prompt 注入：服务端注入的"项目基因"块始终置于用户 prompt 之前，不允许覆盖
- token 估算：超限时降级为禁用工具的纯聊天

---

## P3 — 原型实现 + 在线预览

**目标**：AI 生成单文件 HTML/React 原型，入库后通过 `/preview/[id]` 在 iframe sandbox 渲染。

### 数据库（`drizzle/0021_prototypes.sql`）

- `prototypes`：`id, session_id(FK cascade), requirement_id(FK set null), project_id(FK set null), title, framework(html|react-standalone), source(text), preview_token(uuid 防遍历), status(pending|generating|ready|error), error, version(default 1), creator_id, created_at, updated_at`
- 索引：`(session_id)`、`(project_id)`

### 后端 API

- `POST /api/chat/sessions/[id]/prototypes` 入队 BullMQ
- `GET /api/prototypes/[id]`、`PATCH`（用户手改 source）、`GET /api/prototypes/[id]/status`（轮询）、`POST /api/prototypes/[id]/regenerate`
- `GET /preview/[id]?token=...` 公开渲染：返回 `text/html` 单页

### BullMQ 队列

- 新建 `src/lib/queue/prototype-queue.ts`，复制 `src/lib/queue/analysis-queue.ts` 模式
- `worker.ts` 新增 prototype worker 消费入口（或新建独立 `prototype-worker.ts`）
- worker 内调 `getTextClient().chat()`（非流式，要等完整 source）→ 写库 → SSE 推 `{type:'prototype_ready'}` 到 chat

### 前端

- 新建 `src/app/preview/[id]/page.tsx`：服务端组件，校验 token 后返回 `<iframe srcDoc={source} sandbox="allow-scripts" />`（**不加 allow-same-origin**）
- 新建 `src/components/chat/prototype-card.tsx`：消息卡片，含"查看预览"按钮 + 内联 iframe
- 新建 `src/app/prototypes/page.tsx`：用户全部原型列表

### 核心运行时

- `src/lib/ai/prompts.ts` 新增 `prototypePrompt({description, framework, projectContext})`：严格约束单 HTML 文件、内联 CSS/JS、React 走 CDN + Babel standalone、禁外部 API 调用
- React standalone 模板注入：`react@18/umd + @babel/standalone`，用户代码放 `<script type="text/babel">`

### 安全

- iframe 严格 `sandbox="allow-scripts"`（无 `allow-same-origin`）；srcDoc 模式子框架 origin 为 `null`，无法读父域 cookie/localStorage
- 原型内 fetch/XHR 受 CORS 限制，用 mock 数据
- 源码上限 200KB，超出 worker 拒绝入库

### 复用现有代码

- `src/lib/queue/analysis-queue.ts` — prototype-queue 复制模板
- `src/lib/ai/prompts.ts:70` `buildProjectGeneSection()` — 让原型贴合项目设计语言
- `src/lib/requirements/context.ts:53` `buildRequirementContext()` — 从需求页生成原型时复用

### 验收

- chat 说"帮我画一个登录页面原型"，AI 触发 → 队列 → 卡片显示 → 点击展开 iframe 实时渲染
- `/preview/[id]?token=xxx` 可分享外网访问
- iframe 内不能访问父页面 cookie/localStorage（验证 sandbox）
- React 原型能跑（按钮 onClick 弹窗）

### 风险

- CDN 依赖：unpkg 离线不可用；可自托管到 `public/vendor/`
- 生成失败：长 prompt 易超 token；worker 内 JSON 提取容错（用 ` ``` ` 代码块包裹提取），失败时 raw 错误回写 + 允许重试

---

## P4 — MCP Client + 多项目复用

**目标**：引入 MCP client（stdio + SSE 两种 transport），把 web_search 等迁移为 MCP server 形态；用 `project_agents/project_skills/project_mcps` 多对多表实现项目级 AI 资产挂载。

### 数据库

- `drizzle/0022_mcps.sql`：`mcps { id, name(unique), description, transport(stdio|sse|http), config(jsonb: command/args/env 或 url/headers), credentials_encrypted(AES-256-GCM), is_enabled, creator_id, created_at, updated_at }`
- `drizzle/0023_project_ai_assets.sql`：`project_agents`、`project_skills`、`project_mcps` 三张关联表（`project_id` + 目标 id + `is_default` + unique 约束）
- `skills` 表追加 `mcp_id` 外键（让 MCP tool 自动注册为 skill）

### 后端 API

- `GET/POST/PATCH/DELETE /api/mcps[/:id]`，`POST /api/mcps/[id]/test` 测试连接（listTools）
- `GET/POST/DELETE /api/projects/[id]/agents|skills|mcps` 项目挂载/卸载

### 前端

- 新建 `src/app/mcps/page.tsx`：MCP 列表 + 编辑器（transport 切换时表单变化）
- `src/app/projects/[id]/page.tsx` 新增 tab "AI 资产"
- `agent-switcher.tsx` 升级：session 绑项目时列表前缀显示"本项目挂载"

### 核心运行时

- 引入 `@modelcontextprotocol/sdk`（唯一允许的新依赖，先查 context7 确认最新 API）
- 新建 `src/lib/mcp/client.ts`：`connectMcp(mcp) → { client, tools: BaseSkill[] }`，连完后调 `client.listTools()` 把每个 MCP tool 包成 BaseSkill，name=`mcp__${mcpName}__${toolName}`
- 新建 `src/lib/mcp/manager.ts`：单例 + LRU 缓存（60s 无活动关闭 stdio 子进程），崩溃自动重启（3 次指数退避）
- `src/lib/skills/registry.ts` 升级 `listActiveSkills(ctx)`：合并 builtin + session.metadata.skillIds + project_skills + project_mcps（通过 manager）+ agent.skill_ids

### 凭证加密

- 参考 `src/lib/db/schema.ts:121` `projects.repoTokenEncrypted` 的 AES-256-GCM 模式（`src/lib/crypto.ts`），MCP config.env 中的 API key 加密入库，运行时解密；日志不打印

### 验收

- 配置 stdio MCP（`npx -y @modelcontextprotocol/server-filesystem /tmp`），chat 中能看到 `read_file`/`write_file` 工具
- 项目 A 挂载 agent + skill + MCP；切换到项目 B 时不出现这些资产
- MCP server 进程 60s 无活动后自动退出（验证 LRU）

### 风险

- MCP SDK 版本变动：先查 context7 拉最新文档（`StdioClientTransport`/`SSEClientTransport` 类名可能改）
- stdio 子进程稳定性：manager LRU + 健康检查 + 项目级数量上限（默认 10）
- 内存压力：单项目挂 5+ MCP 时；上限保护

---

## P5 — AI 产出度量（KPI Dashboard）

**目标**：给团队负责人和运营提供"AI 到底值不值"的量化依据。三大复合指标：

| 指标 | 含义 | 一句话解释 |
|---|---|---|
| **Token / 产出比（TER）** | 每 1 万 Token 换来了多少有效产出 | "烧了多少，换来了什么" |
| **AI 辅助覆盖率（ACR）** | 研发工作流中有多少环节挂上了 AI | "你的工作流里 AI 渗透了几个环节" |
| **AI 产出质量（AOQ）** | AI 产出被人工纠正的反向比例 | "AI 生成的东西，被改了多少" |

### 三大指标的精确定义

#### 指标 1 — Token / 产出比（Token Efficiency Ratio, TER）

```
              有效产出量（按场景计量）
TER = ─────────────────────────────────────
       ∑(prompt_tokens + completion_tokens)

场景化有效产出定义：
  chat                → 已采纳的对话消息条数（剔除用户主动删除）
  requirement-analyze → 已采纳的需求分析卡片字段数（编辑后字段记 0.3 权重）
  requirement-compile → 编译产出被采纳的代码行数（Cursor 执行后 git diff 行）
  prototype-gen       → 已保存的原型数量 × 5（折算系数）
  code-search         → AI 引用了源码路径并被用户后续采纳的回答数
  web-search          → AI 引用了外部 URL 并被用户后续采纳的回答数
```

- 单位：产出 / 万 Token（如"3.2 行 / 万 Token"）
- 维度：全局、按用户、按项目、按 agent、按 skill
- 反向指标：**Token 浪费率** = 调用失败/超长截断/被立即删除的 token 占比

#### 指标 2 — AI 辅助覆盖率（AI Coverage Ratio, ACR）

```
                已启用 AI 的环节数
ACR = ───────────────────────────────────── × 100%
            全部业务环节数（当前为 11）

wit-app 的 11 个业务环节：
  ① 项目基因分析（Project Gene）        ✅ 默认启用
  ② 需求澄清（Requirement Clarify）     ✅ 默认启用
  ③ BDD 确认单（BDD Confirmation）      ✅ 默认启用
  ④ 编译指令（Compile Cursor）          ✅ 默认启用
  ⑤ 一致性校验（Consistency Check）     ✅ 默认启用
  ⑥ 任务拆分（Task Breakdown）          ✅ 默认启用
  ⑦ 源码问答（Repo Q&A）                ✅ 默认启用
  ⑧ 知识库问答（Knowledge Q&A）         ✅ 默认启用
  ⑨ 通用对话（General Chat，P0）        ⬜ 待 P0
  ⑩ 原型生成（Prototype Gen，P3）       ⬜ 待 P3
  ⑪ 联网检索（Web Search，P1）          ⬜ 待 P1
```

- 维度：全局、按项目（每个项目实际启用哪些环节）
- 显示：环节矩阵（行=项目，列=11 个环节，单元格=启用/未启用/未上线）

#### 指标 3 — AI 产出质量（AI Output Quality, AOQ）

```
AOQ = 1 − (人工纠正次数 / AI 总产出次数) × 100%

人工纠正事件埋点（必须有用户主动操作的 delta 才算纠正）：
  requirement-analyze → 编辑 BDD 确认单字段
  requirement-compile → 在编译产出页手动改代码后保存
  chat                → 编辑后重发、删除 AI 回复
  prototype-gen       → 手改源码保存 / regenerate
```

- 维度：按环节、按用户、按 agent、按时间段
- 反向：**采纳率** = 100% − AOQ（即"原样采纳的比例"）

### 数据库

- `drizzle/0024_ai_usage_events.sql`：`ai_usage_events { id, event_id(unique 外部 trace), user_id(FK), project_id(FK set null), session_id(FK set null), stage(enum 11 选 1), action(generate|edit|delete|adopt|reject), tokens_in, tokens_out, model, agent_id, skill_ids(jsonb), outcome_kind(adopted|edited|rejected|deleted), outcome_meta(jsonb), created_at }`；索引 `(user_id, created_at)`、`(stage, created_at)`、`(project_id, created_at)`
- `drizzle/0025_ai_kpi_daily.sql`：`ai_kpi_daily { date, user_id, project_id, stage, tokens_in, tokens_out, total_outputs, adopted_outputs, edited_outputs, rejected_outputs, unique key(date,user_id,project_id,stage) }`；按天物化，加速 Dashboard
- `drizzle/0026_ai_stage_overrides.sql`：`ai_stage_overrides { project_id, stage, enabled, config(jsonb) }` — 项目级开关，对应 ACR 的"是否启用"

### 后端 API（新建 `src/app/api/metrics/`）

- `GET /api/metrics/overview?range=7d|30d|90d&projectId=...&userId=...` → 返回三大指标当前值 + 同比/环比
- `GET /api/metrics/trends?metric=ter|acr|aoq&range=30d&groupBy=day|week` → 折线图数据
- `GET /api/metrics/coverage?projectId=...` → 11 环节矩阵
- `GET /api/metrics/adoption?stage=...&range=30d` → AOQ 按环节拆解
- `GET /api/metrics/export?format=csv&range=30d` → 导出（运营用）

### 前端

- 新建 `src/app/metrics/page.tsx`：总览 Dashboard
  - 顶部 3 个 `StatCard`：TER / ACR / AOQ 当前值 + 环比箭头
  - 中部 1 张折线图（用 `recharts`，已存在于 `package.json`）
  - 下部 2 列：左 ACR 环节矩阵（11×N 表格），右 AOQ 按环节柱状图
- 新建 `src/components/metrics/kpi-trend-chart.tsx`：折线（支持 metric 切换）
- 新建 `src/components/metrics/coverage-matrix.tsx`：环节启用矩阵
- 新建 `src/components/metrics/adoption-table.tsx`：按环节采纳/纠正明细

### 核心运行时

- 新建 `src/lib/metrics/track.ts`：`trackUsage({ userId, projectId, sessionId, stage, action, tokensIn, tokensOut, model, agentId, skillIds, outcome })`；**同步写表 + 异步发到 BullMQ `metrics-aggregator-queue`**
- 新建 `src/lib/metrics/aggregate.ts`：每日 00:30 跑一次的 cron worker，把 `ai_usage_events` 聚合到 `ai_kpi_daily`
- 新建 `src/lib/metrics/ter.ts` / `acr.ts` / `aoq.ts`：纯函数，输入时间范围 + 维度，输出指标值；单测覆盖
- 改造 `src/lib/chat/runner.ts`：每次 LLM 调用完成后调 `trackUsage({stage:'chat', action:'generate', ...})`
- 改造 `src/lib/requirements/*`：5 个已有阶段（analyze/clarify/compile/consistency/task）补埋点
- 改造 `src/app/requirements/[id]/output/page.tsx`：用户编辑 BDD 字段时调 `trackUsage({stage:'requirement-analyze', action:'edit', outcome:'edited'})`

### 复用现有代码

- `src/lib/ai/providers.ts:70` — LLM 调用入口，加一层 wrapper 自动捕获 `usage.prompt_tokens` / `usage.completion_tokens`
- `src/lib/queue/analysis-queue.ts` — `metrics-aggregator-queue` 直接复制模板
- `src/components/ui/stat-card.tsx` — KPI 顶部卡片直接复用
- `src/components/ui/page-header.tsx` — 页头复用
- `recharts`（已在依赖中）— 折线图

### 验收

- 跑一遍完整流程（建需求 → clarify → compile → 生成原型），`/metrics` 三大指标有真实数值
- TER 数字随场景拆开（chat / requirement-analyze / requirement-compile / prototype-gen 分行显示）
- ACR 矩阵准确反映项目实际启用的环节
- AOQ：人为编辑 BDD 确认单字段后，对应的 `requirement-analyze` 环节"采纳率"立即下降
- CSV 导出能用 Excel 打开

### 风险

- 埋点漏报：所有新增的 LLM 调用入口（chat runner / prototype worker / agents）必须强制走 `trackUsage()`；用代码评审 + 单测保护
- 高频写库：`ai_usage_events` 写入频繁；用 BullMQ 异步批量写，主链路不阻塞
- AOQ 误判：用户"重新生成"不等于"纠正"，必须用 `outcome_meta.diff` 字段判断是否真改了内容
- 隐私：`outcome_meta` 不能存原文，只存 hash 或 diff stat（行数/字符数变化）
- 数据回填：P5 上线前的历史 LLM 调用无法补埋点，明确告知运营"指标从 P5 上线日起算"

---

## 全局风险清单

| # | 风险 | 阶段 | 缓解 |
|---|---|---|---|
| R1 | Drizzle `_journal.json` 漏补 | 全部 | 每个迁移创建后立即手工追加 entries，参照 0017 模式 |
| R2 | SSE 在 Next.js 16 + Windows 兼容性 | P0/P1 | 用 Web Streams API（ReadableStream），仿 `repo-analysis/chat/route.ts` 已验证可行 |
| R3 | DeepSeek/Qwen tool calling 偶发 JSON 解析失败 | P1/P2/P3 | 复用 `src/lib/repo/agent.ts:376-384` 的 try/catch 容错 |
| R4 | 用户自定义 system prompt 越权 | P2 | 服务端注入的"项目基因"块始终在用户 prompt 之前，不允许覆盖；不允许禁用反幻觉约束 |
| R5 | iframe sandbox 绕过 | P3 | 严格 `sandbox="allow-scripts"`（无 `allow-same-origin`），srcDoc 模式 origin=null |
| R6 | MCP stdio 子进程泄漏 | P4 | manager LRU + 健康检查 + 项目级数量上限 |
| R7 | chat_messages 表膨胀 | P0+ | 已加索引；后续可加 PG 分区，P0 不做 |
| R8 | BullMQ 任务失败静默 | P3 | worker 必须把错误写入 `prototypes.error` + SSE 推 `{type:'error'}` |
| R9 | conversations 与 chat_sessions 数据双轨 | P0 | 明确边界，不做数据迁移 |
| R10 | Next.js 16 破坏性变更 | 全部 | 严守 `wit-app/AGENTS.md`：写代码前查 `node_modules/next/dist/docs/` |
| R11 | 埋点漏报 / 高频写库压力 / AOQ 误判 | P5 | 强制走 `trackUsage()` + BullMQ 异步批量写 + `outcome_meta.diff` 判断真改 |

---

## 关键文件清单（按修改频率排序）

1. `wit-app/src/lib/db/schema.ts` — P0-P4 都要追加表定义与 type 导出
2. `wit-app/src/lib/repo/agent.ts` — BaseSkill/BaseAgent/ReAct 循环的代码蓝本（P1/P2 大量复用 23-110 行 TOOLS 与 254-424 行流式循环）
3. `wit-app/src/lib/requirements/context.ts` — `buildChatContext` 的范式（P0 直接包一层调 53-144 行）
4. `wit-app/src/app/api/projects/[id]/repo-analysis/chat/route.ts` — 所有 SSE 路由模板（63-100 行 ReadableStream 写法）
5. `wit-app/src/components/chat/chat-container.tsx` — P0 必须改造（去掉 requirementId 强依赖），P2 的 agent-switcher 嵌入此组件

辅助：`wit-app/drizzle/meta/_journal.json`（每次新增迁移必改）、`wit-app/src/lib/ai/providers.ts`（全程依赖不修改）、`wit-app/src/lib/queue/analysis-queue.ts`（P3 prototype-queue 复制模板）。

---

## 排期建议

| 阶段 | 工作量（人天） | 阻塞依赖 |
|---|---|---|
| P0 | 3-4 | 无 |
| P1 | 3-4 | P0 |
| P2 | 2-3 | P1 |
| P3 | 4-5 | P2 |
| P4 | 5-7 | P1（BaseSkill 接口稳定后才能桥接 MCP） |
| P5 | 3-4 | P0（只要有 chat runner 就能埋点；ACR 矩阵依赖 P0-P4 全部完成才能反映真实覆盖率） |

总计约 20-27 人天，可拆分两人并行（P0+P1 一人，P3+P4 一人在 P2 完成后介入；P5 可由第三人随时介入）。

---

## 验证（端到端）

实施完每阶段后按以下顺序在本地（`pnpm db:start` + `pnpm dev` + `pnpm worker`）验证：

**P0**：`/chat` 发消息 → 收到流式 token → 刷新页面历史仍在 → 从 `/projects/[id]` 进入 chat 能引用项目代码

**P1**：在 chat 右侧 skill 面板勾选 `web_search` → 问"Next.js 16 新特性" → AI 发起 tool_call → 引用真实 URL；同样验证 `knowledge_search` / `code_search`

**P2**：`/agents` 创建自定义 agent（自定义 system prompt + 勾 web_search）→ 回 `/chat` 切换到该 agent → 行为符合 prompt 定义

**P3**：chat 中说"画一个登录页原型" → 卡片显示生成中 → ready 后展开 iframe 看到可交互原型 → `/preview/[id]?token=...` 外网可访问 → 浏览器 DevTools 验证 iframe 内 `document.cookie` 为空（sandbox 生效）

**P4**：`/mcps` 配置 `npx -y @modelcontextprotocol/server-filesystem /tmp` → 测试连接看到 read_file/write_file → 在项目 A 挂载 → 项目 A 的 chat agent-switcher 显示挂载资产 → 项目 B 不显示 → 60s 不活动后任务管理器确认子进程退出

**P5**：跑完整流程（建需求 → clarify → compile → 生成原型 + 一两次对话）→ 打开 `/metrics` → 三大指标有真实数值 → TER 按场景分行显示 → ACR 矩阵准确反映项目启用的环节 → 编辑 BDD 确认单某字段后刷新 AOQ → 对应环节"采纳率"立即下降 → 导出 CSV 用 Excel 打开无乱码
