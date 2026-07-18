# 调度中心开发方案

## 1. 背景与目标

### 现状

当前系统的 `scheduler_jobs` 表与任务（`tasks`）之间是 **1:1** 关系，通过 `task_id` 字段上的 `.unique()` 唯一约束来保证。这意味着每个任务最多只能有一条调度记录。

### 问题

1. **任务无法重复执行**：任务完成后，对应的 `scheduler_job` 记录仍然存在且占据唯一约束，导致该任务无法被重新调度执行。
2. **没有执行历史**：每个任务只有一条 `scheduler_job` 记录，无法追溯之前的执行记录、失败原因等历史信息。
3. **缺少可视化界面**：没有页面可以查看调度状态、失败记录、执行历史等信息，排障困难。

### 目标

1. 将 `scheduler_jobs` 与 `tasks` 的关系从 1:1 改为 **1:N**，允许同一任务产生多条调度记录。
2. 新增 **调度中心** 页面，提供统计概览、任务调度状态、执行历史查看、失败任务重新执行等功能。
3. 改造现有 API 逻辑，使其兼容 1:N 模型。

---

## 2. 数据模型变更

### 2.1 scheduler_jobs 表改造

**文件**：`wit-app/src/lib/db/schema.ts`（第 217-222 行）

移除 `task_id` 上的 `.unique()` 约束：

**Before**：
```
taskId: uuid("task_id").notNull().unique().references(() => tasks.id, {onDelete: "cascade"})
```

**After**：
```
taskId: uuid("task_id").notNull().references(() => tasks.id, {onDelete: "cascade"})
```

### 2.2 生成 Migration

Schema 变更后，执行：
```bash
drizzle-kit generate
drizzle-kit migrate
```

### 2.3 现有字段说明

无需新增字段。现有字段已能覆盖所有需求：

| 字段 | 类型 | 用途 |
|---|---|---|
| `executionPlan` | jsonb | 执行计划详情 |
| `reviewReport` | text | 评审报告 |
| `reviewGrade` | text | 评审等级 |
| `resultSummary` | text | 结果摘要 |
| `errorMessage` | text | 错误信息 |
| `attemptCount` | integer | 尝试次数 |
| `startedAt` | timestamp | 开始时间 |
| `finishedAt` | timestamp | 完成时间 |
| `branchName` | text | 分支名 |

---

## 3. API 变更

### 3.1 GET /api/scheduler/pending

**文件**：`wit-app/src/app/api/scheduler/pending/route.ts`

**变更内容**：不再使用 `NOT IN` 子查询排除所有已有 scheduler_job 的任务，而是改为检查每个任务的**最新一条** scheduler_job 的状态。

**判断逻辑**：
- 任务没有任何 `scheduler_job` → 可调度
- 任务最新的 `scheduler_job` 状态为 `failed` → 可调度
- 其他情况 → 不可调度（已调度/执行中/已完成）

**SQL 实现方式**：
```sql
LEFT JOIN LATERAL (
  SELECT status FROM scheduler_jobs
  WHERE task_id = tasks.id
  ORDER BY created_at DESC LIMIT 1
) latest_job ON true
WHERE tasks.status = 'pending'
  AND tasks.cursor_instruction IS NOT NULL
  AND (latest_job IS NULL OR latest_job.status = 'failed')
```

### 3.2 POST /api/scheduler/jobs

**文件**：`wit-app/src/app/api/scheduler/jobs/route.ts`

**变更内容**：移除基于 `task_id` 唯一约束的 `onConflictDoUpdate` upsert 逻辑，改为纯 `INSERT`——每次调用创建一条新的 `scheduler_job` 记录。

**Before**：使用 `onConflictDoUpdate` 依赖 task_id 唯一约束
**After**：直接 `db.insert(schedulerJobs).values({...})`

保留行为：创建新 job 时，将任务状态设置为 `in_progress`。

### 3.3 POST /api/scheduler/complete

**文件**：`wit-app/src/app/api/scheduler/complete/route.ts`

**变更内容**：原有的 upsert 逻辑也依赖唯一约束，需改为查找该任务的最新 job 并直接更新。

```typescript
// 查找该任务的最新 scheduler_job
const [latestJob] = await db
  .select({id: schedulerJobs.id})
  .from(schedulerJobs)
  .where(eq(schedulerJobs.taskId, taskId))
  .orderBy(desc(schedulerJobs.createdAt))
  .limit(1);

if (latestJob) {
  await db.update(schedulerJobs).set({...}).where(eq(schedulerJobs.id, latestJob.id));
}
```

**任务状态变更逻辑保持不变**：
- `status=done` → 任务变为 `ai_completed`
- `status=failed` → 任务重置为 `pending`（可被重新调度）

### 3.4 NEW: GET /api/scheduler/dashboard

**文件**：`wit-app/src/app/api/scheduler/dashboard/route.ts`（新建）

调度中心页面的数据接口。

**查询逻辑**：
1. 获取所有任务（关联项目名称）
2. 对每个任务，获取最新的 `scheduler_job`
3. 统计每个任务的 `scheduler_job` 总数（历史记录数）

**响应结构**：
```json
{
  "stats": {
    "total": 20,
    "pending": 5,
    "inProgress": 3,
    "completed": 8,
    "failed": 4
  },
  "tasks": [
    {
      "taskId": "uuid",
      "title": "任务名称",
      "taskStatus": "pending",
      "projectId": "uuid",
      "projectName": "项目名",
      "latestJob": {
        "id": "uuid",
        "status": "executing",
        "branchName": null,
        "attemptCount": 0,
        "startedAt": "2026-06-09T10:30:00Z",
        "finishedAt": null,
        "errorMessage": null,
        "reviewGrade": null,
        "resultSummary": null
      },
      "jobHistoryCount": 2
    }
  ]
}
```

### 3.5 NEW: GET /api/scheduler/jobs/history?taskId=xxx

**文件**：`wit-app/src/app/api/scheduler/jobs/history/route.ts`（新建）

返回指定任务的所有 `scheduler_job` 记录，按 `createdAt` 降序排列（最新的在前）。

**响应结构**：
```json
{
  "jobs": [
    {
      "id": "uuid",
      "status": "failed",
      "branchName": null,
      "executionPlan": {},
      "reviewReport": "...",
      "reviewGrade": "C",
      "resultSummary": null,
      "errorMessage": "Compilation error...",
      "attemptCount": 3,
      "startedAt": "2026-06-09T14:30:00Z",
      "finishedAt": "2026-06-09T14:35:12Z",
      "createdAt": "2026-06-09T14:30:00Z"
    }
  ]
}
```

---

## 4. 前端页面

### 4.1 侧边栏导航

**文件**：`wit-app/src/components/layout/sidebar.tsx`

在"执行"区域新增菜单项：
```typescript
{label: "调度中心", href: "/scheduler", icon: Activity}
```

图标：`Activity`（来自 `lucide-react`）

### 4.2 调度中心页面

**文件**：`wit-app/src/app/scheduler/page.tsx`（新建）

#### 页面结构

1. **统计卡片**：4 列 grid，显示 待调度 / 执行中 / 已完成 / 执行失败 数量
2. **筛选工具栏**：项目筛选、状态筛选、搜索框
3. **任务列表表格**：
   - 列：任务名称、项目、任务状态、调度状态、操作
   - 调度状态根据最新 job 的 `status` 显示不同图标和颜色
   - 失败任务显示"重新执行"按钮
4. **展开详情**：点击"详情"展开执行历史面板
   - 显示该任务的所有 `scheduler_job` 记录
   - 每条记录显示：序号、状态、时间范围、耗时、错误信息
5. **分页**：底部分页导航

#### 状态样式映射

| 调度状态 | 图标 | 颜色 |
|---|---|---|
| 等待调度（无 job） | Clock | slate-500 |
| pending | Clock | amber-500 |
| planning | Loader2 | blue-500 |
| executing | Loader2 | blue-600（动画） |
| reviewing | Eye | violet-500 |
| done | CheckCircle | emerald-600 |
| failed | XCircle | red-500 |

### 4.3 "重新执行"交互

点击"重新执行"按钮：
1. 调用 `POST /api/scheduler/jobs` 创建新的 `scheduler_job` 记录
2. 任务状态自动变为 `in_progress`
3. 刷新列表显示最新状态

---

## 5. 实施步骤

| 步骤 | 内容 | 涉及文件 |
|---|---|---|
| 1 | Schema 变更：去掉 unique 约束 | `src/lib/db/schema.ts` |
| 2 | 生成并执行 migration | `drizzle-kit generate && drizzle-kit migrate` |
| 3 | 改造 /api/scheduler/pending | `src/app/api/scheduler/pending/route.ts` |
| 4 | 改造 /api/scheduler/jobs POST | `src/app/api/scheduler/jobs/route.ts` |
| 5 | 改造 /api/scheduler/complete | `src/app/api/scheduler/complete/route.ts` |
| 6 | 新增 /api/scheduler/dashboard | `src/app/api/scheduler/dashboard/route.ts`（新建） |
| 7 | 新增 /api/scheduler/jobs/history | `src/app/api/scheduler/jobs/history/route.ts`（新建） |
| 8 | 侧边栏新增菜单 | `src/components/layout/sidebar.tsx` |
| 9 | 调度中心页面 | `src/app/scheduler/page.tsx`（新建） |

---

## 6. 验证方案

1. 启动 dev server，访问 `/scheduler` 确认页面正常渲染
2. 确认统计数据与实际数据一致
3. 展开详情确认执行历史正确显示
4. 失败任务点击"重新执行"确认创建新 job
5. 调用 `/api/scheduler/pending` 确认只返回待调度任务
6. 任务完成后改回 `pending` 状态，确认能被重新调度
