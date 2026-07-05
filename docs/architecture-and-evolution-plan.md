# WIT AI 开发辅助平台 - 架构分析与演进规划

## 1. 当前架构概览

本项目采用经典的 **“控制面 (Web/API) + 数据面 (本地调度引擎)”** 分离架构，非常适合分布式 AI 算力协同：

*   **控制面 (`@wit-app`)**：基于 Next.js 构建，负责核心业务逻辑、数据持久化（PostgreSQL + Drizzle ORM）、用户与项目管理、需求拆解（AI 介入）以及为本地节点提供任务 API。
*   **数据面 (`@scheduler`)**：基于 Node.js 构建，运行在开发者本地环境。负责通过轮询向控制面拉取任务，并在本地利用 Claude CLI 驱动多 Agent（Planner, Developer, Reviewer）进行代码编写、Git 操作与反思迭代（Reflection Loop）。

## 2. 核心业务模型分析

当前数据库 (`schema.ts`) 已具备良好的扩展基础：
*   `users` / `roles`：定义了用户与角色的基础关系。
*   `projects` / `user_projects`：实现了项目与用户的多对多关联。
*   `requirements` -> `outputs` -> `tasks`：实现了从需求到具体开发任务的层层拆解。
*   `scheduler_jobs`：记录了任务在本地执行的生命周期与 Review 评级。

---

## 3. 高级功能与架构演进规划

为了将本项目打造成企业级的 AI 辅助开发平台，建议在后续迭代中重点规划以下功能：

### 3.1 本地调度器的身份认证与任务分发 (PAT 机制)
**目标**：解决本地 Scheduler 如何识别当前用户，并安全地拉取属于该用户的任务。
*   **实现方案**：
    1. 在 Web 端引入 **个人访问令牌 (Personal Access Token)** 机制。
    2. 本地 Scheduler 在 `.env` 中配置该 Token 及自身期望承担的职责（如 `SCHEDULER_ROLE=frontend`）。
    3. Web 端 API (`/api/scheduler/pending`) 通过 Token 校验身份，仅下发该用户有权限参与的项目的任务，并根据角色标签进行精准路由。
*   **价值**：实现分布式算力共享，团队成员可以各自运行本地节点，协同完成同一个大型项目。

### 3.2 多 Agent 协同与角色特化 (Specialized Agents)
**目标**：打破单一 Developer Agent 的局限，提升复杂任务的解决能力。
*   **实现方案**：
    1. 在 Web 端拆解 Task 时，为 Task 打上角色标签（如前端、后端、DBA、测试）。
    2. 针对不同角色，在 `@scheduler/agents/` 下提供特化的 System Prompt。
    3. 为不同角色提供不同的本地工具链（例如前端 Agent 可调用本地浏览器测试，后端 Agent 可连接本地数据库）。

### 3.3 知识库 (Knowledge Base) 的角色与领域隔离
**目标**：提升 RAG（检索增强生成）的精准度，减少 AI 编码时的幻觉。
*   **实现方案**：
    1. 扩展现有的 `knowledge_entries`，增加角色/领域标签。
    2. 当特定角色的 Agent 启动时，只检索与其角色相关的代码规范、业务逻辑或 API 文档。
    3. 避免前端 Agent 检索到后端的底层架构文档从而产生上下文干扰。

### 3.4 精准消息触达与通知中心改造
**目标**：将通知逻辑从本地 Scheduler 剥离，实现基于用户的精准消息路由。
*   **实现方案**：
    1. **职责上移**：废弃本地 Scheduler 的直接推送逻辑。本地任务完成后，仅调用 Web 端的 `/api/scheduler/complete` 回调。
    2. **多渠道支持**：在 Web 端集成企业微信应用消息、钉钉机器人或 WxPusher 等更现代的推送方案。
    3. **精准路由**：Web 端接收到任务完成信号后，通过 `taskId` 溯源到具体的 `userId`，并根据该用户的通知偏好，将 Review 报告精准推送到其个人微信或工作软件中。

### 3.5 Human-in-the-Loop (HITL) 深度集成
**目标**：让人类开发者更优雅地介入 AI 的工作流。
*   **实现方案**：
    1. 在 Web 端开发直观的 **Code Review 界面**。
    2. 当本地 Reviewer Agent 给出评级后，如果评级较低或需要人工确认，系统暂停自动 Push，等待人类在 Web 端查看 Diff。
    3. 人类可以直接在 Web 端输入修改意见，系统将意见作为新的 Prompt 下发给本地 Scheduler 继续迭代。

### 3.6 CI/CD 自动化闭环
**目标**：利用现有工程基建保证 AI 产出质量。
*   **实现方案**：
    1. Agent 提交代码到本地分支后，本地 Scheduler 自动触发项目的 Lint 和 Unit Test 命令。
    2. 如果测试失败，Scheduler 自动抓取报错日志，作为上下文喂给 Developer Agent 进行 **Auto-fix (自动修复)**，直到测试通过后再进入 Review 阶段。