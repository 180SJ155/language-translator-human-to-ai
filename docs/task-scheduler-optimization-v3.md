# WIT 任务调度优化方案 v3

> 日期：2026-06-09
> 状态：待实施

---

## 一、背景与问题

### 当前架构

```
需求(Requirement) → 编译(Compile) → 产出(Output.cursorInstructions) → 任务(Tasks)
                                                                          ↑ 仅 UI 展示
调度中心(Scheduler) → 拉取 compiled 状态的 Requirement → 执行 → scheduler_jobs(requirementId)
```

**问题 1：调度粒度不匹配**

调度中心以 Requirement 为执行单元，但看板以 Task 为展示单元。`scheduler_jobs` 通过 `requirementId` 关联（1:1），无法支持一个需求产出多个独立任务分别执行。

**问题 2：编译拆分过细**

当前编译提示词（`compilePrompt`）要求"将业务确认单拆分为多个独立的 Task"，并且"禁止把所有 Task 合并成一个"。这导致同一个需求下的多个任务之间有很强的代码关联性（如 A 任务创建的组件被 B 任务引用），不适合分开独立执行。

既然任务最终由 AI 执行，强关联的任务合并为一个更合理——减少上下文切换、避免跨任务依赖问题。

**问题 3：缺少"AI 已完成"状态**

当前 task_status 只有 `pending / in_progress / completed` 三种。AI 执行完毕后无法区分"AI 做完了等人审核"和"人工确认通过"这两种状态，也没有记录分支信息。

---

## 二、改动概览

### 2.1 编译提示词优化

**目标**：只拆分代码关联性低的独立任务，强关联的功能合并为一个任务。

**文件**：`wit-app/src/lib/ai/prompts.ts` — `compilePrompt()`

**当前拆分规则**：
```
1. 将业务确认单拆分为多个独立的 Task
2. 每个 Task 必须包含：标题、依赖关系、操作步骤（具体到文件路径）、验收标准
...
严格禁止：
- 禁止把所有 Task 合并成一个 task-1 返回
```

**优化后拆分规则**：
```
## 拆分原则

1. 只有当两个功能模块之间 **没有代码依赖关系** 时，才拆分为不同的 Task
2. 如果模块 A 创建的组件/接口/类型会被模块 B 引用，则 A 和 B 必须合并到同一个 Task 中
3. 判断标准：假设只执行其中一个 Task，另一个 Task 的代码能否独立编译通过？能则可拆分，不能则必须合并
4. 一个需求只产出一个 Task 是完全允许的——如果所有功能模块之间都有关联，就不应该强行拆分
5. 典型可拆分场景：前端页面 vs 后端接口（无直接 import 关系）、独立的配置文件变更、独立的文档更新

## 编译规则

1. 基于拆分原则将业务确认单编译为一个或多个 Task
2. 每个 Task 必须包含完整的上下文，让 AI Agent 能独立执行（不依赖其他 Task 的执行结果）
3. 每个 Task 包含：标题、操作步骤（具体到文件路径）、验收标准
4. 步骤中要明确指出需要新建的文件路径、使用的组件库
5. 指令要足够具体，让 AI Agent 能直接执行
6. 文件路径必须与项目基因中的目录结构完全吻合，不得臆造
```

**移除的严格禁止项**：
- ~~禁止把所有 Task 合并成一个 task-1 返回~~ → 删除，允许单任务输出

### 2.2 数据库变更

#### 2.2.1 task_status 枚举新增 `ai_completed`

```sql
ALTER TYPE task_status ADD VALUE 'ai_completed' AFTER 'in_progress';
```

状态含义：
- `pending` — 待执行（等待调度中心拉取）
- `in_progress` — AI 正在执行中
- `ai_completed` — AI 已执行完毕，等待人工审核（附带分支信息）
- `completed` — 人工确认通过

#### 2.2.2 tasks 表新增 `branch_name` 字段

```sql
ALTER TABLE tasks ADD COLUMN branch_name TEXT;
```

用于记录 AI 执行后产出的 Git 分支名，供人工审核时 checkout。

#### 2.2.3 scheduler_jobs 表改为关联 task

```sql
-- 移除旧的 unique 约束
ALTER TABLE scheduler_jobs DROP CONSTRAINT scheduler_jobs_requirement_id_unique;
ALTER TABLE scheduler_jobs DROP CONSTRAINT scheduler_jobs_requirement_id_requirements_id_fk;

-- 新增 task_id 列
ALTER TABLE scheduler_jobs ADD COLUMN task_id UUID REFERENCES tasks(id) ON DELETE CASCADE;
ALTER TABLE scheduler_jobs ADD CONSTRAINT scheduler_jobs_task_id_unique UNIQUE(task_id);

-- 迁移数据后移除旧列（或保留做兼容）
-- ALTER TABLE scheduler_jobs DROP COLUMN requirement_id;
```

### 2.3 状态流转

```
                    ┌──────────────────────────────┐
                    │                              │
                    ▼                              │
  [pending] ──→ [in_progress] ──→ [ai_completed] ─┤──→ [completed]
     ▲                                │            │
     │                                │            │
     └────────────────────────────────┘            │
              人工驳回/要求重做                      │
                                                   │
                                         人工确认通过
```

- `pending → in_progress`：调度中心拉取并开始执行
- `in_progress → ai_completed`：AI 执行完毕，写入分支名
- `ai_completed → completed`：人工审核通过
- `ai_completed → pending`：人工驳回，调度中心将重新拉取执行

### 2.4 Pending API 改造

**文件**：`wit-app/src/app/api/scheduler/pending/route.ts`

改为查询 `tasks` 表：

```
SELECT tasks.*, projects.*
FROM tasks
INNER JOIN projects ON projects.id = tasks.project_id
WHERE tasks.status = 'pending'
  AND tasks.cursor_instruction IS NOT NULL
  AND tasks.id NOT IN (
    SELECT task_id FROM scheduler_jobs WHERE status != 'failed'
  )
ORDER BY tasks.created_at
```

### 2.5 Complete 回调 API 改造

**文件**：`wit-app/src/app/api/scheduler/complete/route.ts`

- 接收 `taskId`（替代 `requirementId`）
- 完成时更新 `tasks.status = 'ai_completed'`
- 写入 `tasks.branch_name`

### 2.6 Scheduler 改造

**涉及文件**：
- `scheduler/src/types.ts` — 类型从 `WitRequirement` 改为 `WitTask`
- `scheduler/src/db.ts` — API 调用改为 task 维度
- `scheduler/src/orchestrator.ts` — 执行单元改为 task，分支名改为 `wit/task-{taskId前8位}`

### 2.7 看板 UI 改造

**文件**：`wit-app/src/app/tasks/page.tsx`

- 看板新增第 4 列：`ai_completed`（"AI已完成/待审核"，橙色主题）
- 卡片上显示分支名

**文件**：`wit-app/src/app/tasks/[id]/page.tsx`

- 详情页新增 `ai_completed` 状态样式（橙色/黄色主题）
- 分支信息展示区（分支名 + 一键复制 `git checkout xxx` 命令）
- scheduler job 的审核评级、摘要信息展示
- "驳回重做"按钮（状态改回 `pending`）
- "确认通过"按钮（状态改为 `completed`）

---

## 三、涉及文件清单

| 类型 | 文件路径 | 改动说明 |
|------|----------|----------|
| 提示词 | `wit-app/src/lib/ai/prompts.ts` | 优化 compilePrompt 拆分规则 |
| Schema | `wit-app/src/lib/db/schema.ts` | task_status 新增值、tasks 加字段、schedulerJobs 改关联 |
| Migration | `wit-app/drizzle/新迁移文件.sql` | 数据库变更 |
| API | `wit-app/src/app/api/scheduler/pending/route.ts` | 改为查询 tasks |
| API | `wit-app/src/app/api/scheduler/complete/route.ts` | 改为接收 taskId |
| API | `wit-app/src/app/api/scheduler/jobs/route.ts` | 改为 taskId 关联 |
| API | `wit-app/src/app/api/scheduler/jobs/[id]/route.ts` | 同步调整 |
| API | `wit-app/src/app/api/tasks/route.ts` | 返回 branchName |
| API | `wit-app/src/app/api/tasks/[id]/route.ts` | 返回 branchName + job 信息 |
| Page | `wit-app/src/app/tasks/page.tsx` | 看板新增 ai_completed 列 |
| Page | `wit-app/src/app/tasks/[id]/page.tsx` | 详情页：分支信息、审核信息、驳回/通过按钮 |
| Scheduler | `scheduler/src/types.ts` | WitRequirement → WitTask |
| Scheduler | `scheduler/src/db.ts` | API 路径和参数改为 task 维度 |
| Scheduler | `scheduler/src/orchestrator.ts` | 执行单元改为 task |

---

## 四、实施计划

| 阶段 | 内容 | 预计工时 |
|------|------|----------|
| Phase 1 | 编译提示词优化（prompts.ts） | 0.5h |
| Phase 2 | 数据库变更（schema + migration） | 1h |
| Phase 3 | API 改造（pending / complete / jobs / tasks） | 2h |
| Phase 4 | Scheduler 改造（types / db / orchestrator） | 1.5h |
| Phase 5 | 看板 UI 改造（列表页 + 详情页） | 2h |
| Phase 6 | 端到端测试 | 1h |

总计约 **8 小时**。建议按 Phase 顺序实施，每个 Phase 完成后可独立验证。
