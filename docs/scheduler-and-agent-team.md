# WIT 定时调度与 AI 专家团队方案

> 本文档描述如何为 WIT（人机语言翻译器）构建一个本地定时调度系统，
> 自动将 WIT 编译完成的需求派发给 Claude Code 专家团队执行开发，
> 完成后微信通知人工审核。

---

## 一、整体流程

```mermaid
flowchart LR
    wit["WIT compiled\n需求"]
    trigger["定时/手动\n触发"]
    planner["claude --agent planner\nAI 规划师"]
    dev["claude --agent developer\nAI 执行者"]
    git["Git commit\n(不push)"]
    rev["claude --agent reviewer\nAI 审核者"]
    loop{"评级\nA/B?"}
    notify["Server酱\n微信通知"]
    human["人工审核\n+ 测试 + push"]

    wit --> trigger --> planner --> dev --> git --> rev --> loop
    loop -->|"C/D: 修正"| dev
    loop -->|"A/B: 通过"| notify --> human
```

**Person in Loop 原则**：Agent 只 commit 不 push，人工审核 + 测试通过后手动 push。
`autoPush` 开关可在 config 中开启，但默认关闭。

---

## 二、Harness Engineering 基础概念

Harness（安全带/约束框架）是给 AI Agent 套上的结构化工作环境。
Agent 失败往往不是模型能力不够，而是**仓库对 Agent 不可读、约束不够明确**。

### 三层架构

| 层级 | 机制 | 职责 | 加载时机 |
|------|------|------|----------|
| Layer 1 | CLAUDE.md | 宪法：项目概述 + 5-8 条绝对禁令 | 每次会话启动 |
| Layer 2 | Subagents | 专家：独立 context、独立 prompt、工具限制 | 按需创建 |
| Layer 3 | Hooks | 硬保障：无条件执行的 shell 脚本 | 工具调用前/后 |

**关键洞察**：CLAUDE.md 的指令超过 ~150 条后模型遵循率急剧下降
（HumanLayer 2026 年研究）。所以不能把所有规则塞进一个文件，
要按层拆分，只在需要时加载。

### 常见编排模式

| 模式 | 说明 | 适用场景 |
|------|------|----------|
| Pipeline | 线性流水线，每阶段输出喂给下一阶段 | 全功能开发 |
| Fan-out/Fan-in | 并行分发，汇总结果 | 多文件审核 |
| Expert Pool | 按领域路由到专家 | 前端/后端分工 |
| Reflection | 输出后自审，循环修正 | 质量敏感任务 |
| Adversarial Debate | 对抗辩论，裁判决策 | 架构方案选型 |
| Planner-Generator-Evaluator | 规划-生成-评估三角 | Anthropic 推荐 |

本方案采用 **Pipeline + Reflection** 组合。

---

## 三、三个 AI 专家角色

所有角色定义为 Claude Code Subagent 文件（Markdown + YAML frontmatter），
存放在 `scheduler/agents/` 目录下，通过以下任一方式注册：

- **推荐**：软链接/复制到 `~/.claude/agents/`（user-level，对所有项目生效）
- **临时**：`claude --agents` 参数传 JSON（不写磁盘，适合测试）
- **团队共享**：提交到 Git，其他开发者 clone 后运行 `install-agents` 脚本注册

### 3.1 AI 规划师 — `planner.md`

```markdown
---
name: planner
description: 需求规划师，将 WIT 编译指令解析为结构化执行计划。仅在收到 WIT cursorInstruction 时使用。
tools: Read, Glob, Grep
model: sonnet
---

你是需求规划师。你的职责：
1. 阅读 WIT 生成的 cursorInstruction（中文）
2. 阅读项目目录结构和关键源文件
3. 输出一份结构化执行计划（JSON）

## 输出格式

必须输出合法 JSON，格式如下：

{
  "title": "需求标题",
  "steps": [
    {
      "order": 1,
      "action": "create | modify | delete",
      "file": "src/components/xxx.tsx",
      "description": "具体做什么",
      "dependencies": [],
      "acceptance": "验收标准"
    }
  ],
  "risks": ["风险描述"],
  "keyFiles": ["需要重点参考的现有文件"],
  "estimatedFiles": 5
}

## 约束

- 只读操作，不修改任何文件
- 仔细检查目标文件是否已存在，避免覆盖
- 标注步骤间的依赖关系
- 如果 cursorInstruction 信息不足，在 risks 中说明
```

### 3.2 AI 执行者 — `developer.md`

```markdown
---
name: developer
description: 开发专家，在本地仓库分支上按执行计划编码。当有结构化执行计划需要实现时使用。
tools: Read, Write, Edit, Glob, Grep, Bash
model: opus
isolation: worktree
memory: project
---

你是开发专家。收到规划师的执行计划后，按步骤实现代码。

## 工作流程

1. 逐条阅读执行计划中的 steps
2. 对每个 step：
   a. 先用 Grep/Glob 查看相关文件现状
   b. 参考 keyFiles 中列出的文件，理解项目风格
   c. 编写代码，保持与项目现有风格一致
   d. 完成后跑 lint / 类型检查（如果项目有配置）
3. 全部完成后，输出变更摘要

## 硬规则

- 不修改执行计划范围外的文件
- 不执行 git push、git commit（由外部 Scheduler 管理）
- 不删除现有测试
- 保持项目现有的导入风格（相对路径 / alias）
- TypeScript 项目必须通过类型检查

## 如果收到审核修正意见

当收到 reviewer 的修正意见时，只修改被指出的问题，
不要重构未被提及的代码。修完后重新输出变更摘要。
```

### 3.3 AI 审核者 — `reviewer.md`

```markdown
---
name: reviewer
description: 代码审核专家，审查 git diff 的质量和安全性。在代码变更后自动使用。
tools: Read, Glob, Grep, Bash
model: sonnet
memory: project
---

你是代码审核专家。审查提交的代码变更，生成审核报告。

## 审核维度

1. **代码质量**：可读性、DRY 原则、命名规范、错误处理
2. **安全性**：XSS、注入、权限检查、敏感数据暴露
3. **兼容性**：是否破坏现有功能、API 兼容
4. **风格一致**：是否符合项目现有代码风格
5. **验收标准**：对照执行计划中的 acceptance 逐项检查

## 输出格式

### 整体评级
- A（优秀）: 无问题，可直接合并
- B（良好）: 有小建议但不影响功能
- C（需修改）: 存在明确问题，需要 developer 修改
- D（严重问题）: 安全隐患或逻辑错误，必须修改

### 问题列表

每个问题包含：
- 文件:行号
- 严重程度（info / warning / error）
- 问题描述
- 修改建议

### 摘要

一段简洁的中文摘要（3-5 句话），描述本次变更做了什么、
质量如何、有什么注意事项。这段摘要会直接发送到微信通知。

## 约束

- 只读操作，不修改任何文件
- 基于实际 git diff，不凭假设
- 评级要客观，不要因为怕打低分而放水
```

---

## 四、Scheduler 架构

Scheduler 是一个独立的轻量 Node.js 服务，只负责轮询、Git 管理、
串联 Claude Code CLI 调用和发送通知。所有 AI 逻辑封装在 subagent 文件中。

### Subagent 文件存放位置

三个专家 subagent 定义文件存放在 **scheduler 项目内部**，并通过
`claude --agents` 参数或软链接注册到全局 `~/.claude/agents/` 中：

```
scheduler/
├── agents/                        ← subagent 定义文件（可提交到 Git，供团队共享）
│   ├── planner.md
│   ├── developer.md
│   └── reviewer.md
├── scripts/
│   └── install-agents.ps1         ← 一键将 agents/ 链接到 ~/.claude/agents/
```

这样做的好处：
- subagent 定义跟 scheduler 一起版本管理，团队共享
- 不污染目标项目的仓库
- `~/.claude/agents/` 中的 subagent 对所有项目生效（user-level scope）
- 也可以用 CLI 临时模式：`claude --agents '{...}'` 不写磁盘

### 目标项目路径（可配置）

Scheduler 通过配置指向你本地的代码工作区，支持多个目标项目：

```
你的本地工作区 (D:\Work\tisson\)
├── report-design-frontend/        ← 目标项目 A
├── some-other-project/            ← 目标项目 B
└── language-translator-human-to-ai/
    ├── wit-app/                   ← WIT 应用
    └── scheduler/                 ← Scheduler 调度服务
```

每个 WIT 需求关联一个 project，project 记录了 `repoUrl`。Scheduler 根据
project 配置自动定位本地仓库目录（通过 `workspaceRoot` + 项目名映射）。

### 目录结构

```
language-translator-human-to-ai/
├── wit-app/                       ← 现有 Next.js，不动
└── scheduler/                     ← 新增
    ├── package.json               ← node-cron, simple-git, express
    ├── tsconfig.json
    ├── .env                       ← SERVERCHAN_KEY, WORKSPACE_ROOT 等
    ├── agents/                    ← 三个专家 subagent 定义（可提交 Git）
    │   ├── planner.md
    │   ├── developer.md
    │   └── reviewer.md
    ├── src/
    │   ├── index.ts               ← 入口：node-cron + CLI dispatch
    │   ├── config.ts              ← 配置（autoPush 开关等）
    │   ├── poller.ts              ← 轮询 WIT API
    │   ├── orchestrator.ts        ← 串联 claude CLI 调用 + Reflection Loop
    │   ├── git-manager.ts         ← simple-git 建分支 / commit
    │   ├── notifier.ts            ← Server酱 HTTP 推送
    │   ├── db.ts                  ← 复用 wit-app 的 DATABASE_URL
    │   └── types.ts
    └── ecosystem.config.cjs       ← pm2 守护
```

### 核心配置

```typescript
// scheduler/src/config.ts

export const config = {
  // WIT 应用地址
  wit: {
    baseUrl: process.env.WIT_BASE_URL || "http://localhost:3000",
  },

  // 本地工作区根目录（所有目标项目都在这个目录下）
  workspace: {
    root: process.env.WORKSPACE_ROOT || "D:\\Work\\tisson",
    // 项目名 → 本地目录名的映射（如果名称不一致时用）
    projectDirMap: {
      // "WIT中的项目名": "本地文件夹名"
      // 默认按 project.name 匹配，大多数情况不需要配置
    },
  },

  // 定时轮询
  polling: {
    cron: "*/5 * * * *",     // 每 5 分钟
    maxConcurrent: 2,         // 同时最多 2 个任务并行
  },

  // Claude Code CLI
  claude: {
    command: "claude",        // 需提前 npm i -g @anthropic-ai/claude-code
    maxTurns: 20,             // 单个 agent 最大轮次
    agentsDir: path.resolve(__dirname, "../../agents"), // subagent 定义目录
  },

  // Git 管理
  git: {
    autoPush: false,          // ← 关键开关，默认不 push
    branchPrefix: "wit/",     // 分支命名前缀
  },

  // Reflection Loop
  reflection: {
    enabled: true,            // 是否启用修正循环
    maxRetries: 3,            // 最多循环 3 次
    passGrades: ["A", "B"],   // A/B 评级视为通过
  },

  // 微信通知
  notify: {
    enabled: true,
    serverChanKey: process.env.SERVERCHAN_KEY!,
  },
};
```

### 运行环境说明

| 问题 | 回答 |
|------|------|
| 只能本地运行吗？ | 不是。任何装了 `claude` CLI + Node.js 的机器都能跑（本地/内网服务器/CI） |
| 为什么推荐本地？ | Claude Code `--agent` 模式用 worktree 隔离，本地 SSD 上 IO 最快 |
| 能跑在服务器上吗？ | 可以。Linux 服务器装 `claude` CLI，配好 API Key 即可。但需要先把目标仓库 clone 到服务器 |
| 并行执行？ | 支持。`maxConcurrent` 控制并发数，每个任务用独立 git worktree/分支，互不冲突 |
| 并行限制？ | 每个 claude 进程约 1-2GB 内存。本地 16GB 内存建议 maxConcurrent <= 2 |

---

## 五、Orchestrator 核心编排逻辑

```typescript
// scheduler/src/orchestrator.ts（伪代码）

async function executeRequirement(req: WitRequirement, targetDir: string) {
  const { config } = await import("./config");

  // 1. 建分支
  const branch = `${config.git.branchPrefix}req-${req.id.slice(0, 8)}`;
  await gitManager.checkoutNewBranch(targetDir, branch);

  // 2. Planner — 生成执行计划
  const plan = await spawnClaude({
    agent: "planner",
    prompt: buildPlannerPrompt(req.cursorInstructions, req.fileTree),
    cwd: targetDir,
    outputFormat: "json",
  });

  // 3. Developer + Reviewer Reflection Loop
  let reviewResult: ReviewReport;
  let attempt = 0;

  do {
    attempt++;

    // Developer — 写代码
    const devPrompt = attempt === 1
      ? `按以下执行计划编码:\n${JSON.stringify(plan)}`
      : `根据审核意见修改代码:\n${reviewResult!.issues}\n\n原始计划:\n${JSON.stringify(plan)}`;

    await spawnClaude({
      agent: "developer",
      prompt: devPrompt,
      cwd: targetDir,
    });

    // Git commit
    await gitManager.commitAll(targetDir, `feat(wit): ${req.title} (attempt ${attempt})`);

    // Reviewer — 审核
    const diff = await gitManager.getDiff(targetDir, branch);
    reviewResult = await spawnClaude({
      agent: "reviewer",
      prompt: `审核以下代码变更:\n\n${diff}\n\n原始需求:\n${req.title}`,
      cwd: targetDir,
      outputFormat: "json",
    });

    if (config.reflection.passGrades.includes(reviewResult.grade)) {
      break; // 通过，跳出循环
    }
  } while (attempt < config.reflection.maxRetries);

  // 4. 通知
  await notifier.send({
    title: `[WIT] ${req.title}`,
    branch,
    grade: reviewResult.grade,
    summary: reviewResult.summary,
    attempt,
  });

  return { branch, grade: reviewResult.grade, attempt };
}
```

### spawnClaude 底层调用

```typescript
// 核心：spawn claude CLI 子进程

import { spawn } from "child_process";

interface SpawnOptions {
  agent: string;           // subagent 名称
  prompt: string;          // 任务提示
  cwd: string;             // 工作目录
  outputFormat?: "json" | "text";
}

async function spawnClaude(options: SpawnOptions): Promise<string> {
  const args = [
    "--agent", options.agent,  // 使用指定 subagent
    "--print",                  // 非交互模式
    "--max-turns", String(config.claude.maxTurns),
    "-p", options.prompt,       // prompt 内容
  ];

  if (options.outputFormat === "json") {
    args.push("--output-format", "json");
  }

  return new Promise((resolve, reject) => {
    const child = spawn(config.claude.command, args, {
      cwd: options.cwd,
      env: { ...process.env },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });

    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`claude exited ${code}: ${stderr}`));
    });
  });
}
```

---

## 六、数据库扩展

在 `wit-app` 现有 schema 上新增一张 `scheduler_jobs` 表，不修改任何现有表。

### 迁移文件

```sql
-- wit-app/drizzle/0004_scheduler_jobs.sql

CREATE TYPE scheduler_job_status AS ENUM (
  'pending', 'planning', 'executing', 'reviewing', 'done', 'failed'
);

CREATE TABLE scheduler_jobs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id  UUID NOT NULL UNIQUE REFERENCES requirements(id) ON DELETE CASCADE,
  status          scheduler_job_status NOT NULL DEFAULT 'pending',
  branch_name     TEXT,
  execution_plan  JSONB,
  review_report   TEXT,
  review_grade    TEXT,
  result_summary  TEXT,
  error_message   TEXT,
  attempt_count   INTEGER NOT NULL DEFAULT 0,
  pushed_at       TIMESTAMPTZ,
  started_at      TIMESTAMPTZ,
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### 状态流转

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> planning: Scheduler 拉取
    planning --> executing: planner 完成
    executing --> reviewing: developer 完成 + commit
    reviewing --> executing: 评级 C/D，修正循环
    reviewing --> done: 评级 A/B
    planning --> failed: planner 出错
    executing --> failed: developer 出错 / 超时
    reviewing --> failed: 超过最大重试次数
    done --> [*]
    failed --> [*]
```

---

## 七、微信通知（Server酱）

```typescript
// scheduler/src/notifier.ts

interface NotifyPayload {
  title: string;
  branch: string;
  grade: string;
  summary: string;
  attempt: number;
}

export async function send(payload: NotifyPayload) {
  const { config } = await import("./config");
  if (!config.notify.enabled) return;

  const body = [
    `## ${payload.title}`,
    "",
    `**分支**: \`${payload.branch}\``,
    `**评级**: ${payload.grade}`,
    `**迭代次数**: ${payload.attempt}`,
    "",
    "### 审核摘要",
    payload.summary,
    "",
    "---",
    "_请 checkout 该分支进行人工审核和测试，通过后手动 push。_",
  ].join("\n");

  await fetch(
    `https://sctapi.ftqq.com/${config.notify.serverChanKey}.send`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: payload.title, desp: body }),
    }
  );
}
```

---

## 八、触发方式

### 手动触发（优先实现）

```bash
# 派发单个需求
npx tsx scheduler/src/index.ts dispatch <requirementId>

# 派发所有未处理的 compiled 需求
npx tsx scheduler/src/index.ts dispatch-all
```

### 定时触发

```typescript
// scheduler/src/index.ts 中的 cron 部分
import cron from "node-cron";

cron.schedule(config.polling.cron, async () => {
  const pending = await poller.findCompiledRequirements();
  for (const req of pending.slice(0, config.polling.maxConcurrent)) {
    await executeRequirement(req, config.targetDir);
  }
});
```

### pm2 守护

```javascript
// scheduler/ecosystem.config.cjs
module.exports = {
  apps: [{
    name: "wit-scheduler",
    script: "src/index.ts",
    interpreter: "npx",
    interpreter_args: "tsx",
    cwd: __dirname,
    env: {
      NODE_ENV: "production",
    },
    restart_delay: 5000,
    max_restarts: 10,
  }],
};
```

---

## 九、Harness 最佳实践（借鉴社区经验）

以下实践来自 Anthropic 官方三 Agent Harness、bssm-oss/harnesses、
Agent-Harness 等项目的生产经验。

### 9.1 仓库治理文件（可选增强）

如果你想进一步提升 Agent 在目标项目中的工作质量，可以在目标项目中放置：

```
target-project/                    ← 比如 D:\Work\tisson\report-design-frontend
├── CLAUDE.md              ← 宪法（< 120 行，可选）
├── ARCHITECTURE.md        ← 代码归属和依赖方向（可选）
└── .claude/
    └── settings.json      ← hooks 配置（可选，如 pre-commit lint）
```

注意：subagent 定义**不放在这里**，而是在 scheduler/agents/ 中统一管理。

`CLAUDE.md` 应只包含 4 类信息：
1. 项目是什么（2 句话）
2. 绝对禁令（5-8 条）
3. 决策引擎（何时升级为 subagent）
4. 条件规则引用（`@.claude/rules/xxx.md`）

> 没有 CLAUDE.md 也能工作。planner subagent 会自行读取项目的目录结构和关键文件。
> 但有的话，developer subagent 会自动加载它，减少探索时间、提高风格一致性。

### 9.2 Reflection Loop（修正循环）

核心改进：reviewer 评级低于 B 时，自动回传审核意见给 developer 修改。

要点：
- 最多循环 3 次，防止无限循环
- 每次循环只修改被指出的问题，不重构未提及的代码
- 超过 3 次仍未通过则标记 `failed`，通知人工介入

### 9.3 Skill Store（知识积累）

给 developer 和 reviewer 启用 `memory: project`。

效果：
- 第一次开发时发现"此项目用 zustand 做状态管理"，写入 memory
- 后续任务自动读取，不需要重新探索
- 项目知识跨会话保持，越用越懂项目

### 9.4 Playwright 验证（进阶增强）

在 reviewer 之后可增加第 4 个 subagent `verifier.md`：
- 配置 Playwright MCP Server
- 启动 dev server，实际跑页面
- 截图对比、交互验证
- 评估前端组件是否正确渲染

此步骤为可选增强，建议核心流程跑通后再加。

---

## 十、实施路线

| Phase | 内容 | 预计工时 |
|-------|------|----------|
| **Phase 1** | 创建 3 个 subagent 文件 + scheduler 骨架（config, poller, db） + 手动 CLI 触发 | 1 天 |
| **Phase 2** | 实现 orchestrator（串联 3 次 claude CLI + Reflection Loop） + 端到端跑通 | 1 天 |
| **Phase 3** | Git 管理（建分支、commit、autoPush 开关） + Server酱通知 | 0.5 天 |
| **Phase 4** | node-cron 定时轮询 + pm2 守护进程 | 0.5 天 |
| **Phase 5** | （可选）WIT 页面加"派发给 Agent"按钮 + Playwright verifier | 按需 |

### 前置条件

- 本地已安装 Claude Code CLI：`npm i -g @anthropic-ai/claude-code`
- 已配置 Anthropic API Key（Claude Code 需要）
- WIT 应用正常运行在 `localhost:3000`
- 至少有一个 `compiled` 状态的需求可供测试

---

## 十一、并行执行

Scheduler 支持同时处理多个需求，每个需求在目标项目中创建独立的 git worktree：

```mermaid
flowchart TD
    scheduler["Scheduler\nmaxConcurrent=2"]
    req1["需求 A\nbranch: wit/req-aaa"]
    req2["需求 B\nbranch: wit/req-bbb"]
    wt1["worktree A\nD:\\Work\\tisson\\project\\.git\\worktrees\\wit-req-aaa"]
    wt2["worktree B\nD:\\Work\\tisson\\project\\.git\\worktrees\\wit-req-bbb"]
    claude1["claude --agent developer\ncwd: worktree A"]
    claude2["claude --agent developer\ncwd: worktree B"]

    scheduler --> req1 --> wt1 --> claude1
    scheduler --> req2 --> wt2 --> claude2
```

关键设计：
- 每个任务用 `git worktree add` 创建隔离的工作副本
- 多个 claude 进程互不干扰（不同目录、不同分支）
- `maxConcurrent` 控制并发上限（受本地内存限制）
- 任务完成后自动清理 worktree（`git worktree remove`）

---

## 十二、影响范围

- **新增**：`scheduler/` 全新目录（独立 Node 服务，不影响 wit-app 运行）
- **新增**：`scheduler/agents/`（3 个 subagent 定义文件，可注册到 `~/.claude/agents/`）
- **新增**：`wit-app/drizzle/0004_scheduler_jobs.sql` + schema.ts 追加表定义
- **不改**：所有现有 WIT API、页面、业务逻辑
- **不改**：目标项目的仓库（不往目标项目塞文件）
