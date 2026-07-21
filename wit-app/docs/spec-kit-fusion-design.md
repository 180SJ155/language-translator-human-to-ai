# spec-kit 融合设计：把 wit-app 升级为可执行的 SDD 平台

> 状态：设计稿（待评审）
> 作者：Tison
> 日期：2026-07-21
> 范围：把 spec-kit 9 个命令 + OpenSpec 的 changeset 思想融合进 wit-app，同时把当前互相孤立的三个功能（一致性校验、AI 测试用例、测试管理）串成一个闭环。

---

## 1. 为什么要做这件事

### 1.1 当前三个孤岛

wit-app 已经有以下三块能力，但它们彼此不通：

| 能力 | 实现位置 | 问题 |
|---|---|---|
| 一致性校验 | [src/app/api/requirements/[id]/compile/route.ts:277-317](src/app/api/requirements/[id]/compile/route.ts#L277-L317) 调 `consistencyPrompt` | 报告嵌在 `outputs.cursorInstructions` 里，纯展示，**无动作按钮**；用户不知道校验失败后该做什么 |
| AI 生成测试用例 | [src/app/api/tasks/[id]/test-cases/route.ts](src/app/api/tasks/[id]/test-cases/route.ts) 调 `testCasePrompt` | 写到 `tasks.testCases` jsonb 字段（[schema.ts:269](src/lib/db/schema.ts#L269)），**永远进不了** [testCases 表](src/lib/db/schema.ts#L791) |
| 测试管理 | `testCases` + `testRuns` + `testRunCases` + `defects` 四张表 | 表结构完整，但 AI 生成的 draft 用例**根本不会落到这里**，执行/缺陷统计自然失效 |

### 1.2 用户原话总结

> "我感觉目前这些都没有串联起来，这些功能"

### 1.3 spec-kit 给我们的启发

GitHub spec-kit 的核心命题是 **"specifications become executable"**：spec 不是文档，而是可机器校验、可追溯、可演进的源代码。9 个命令覆盖了 spec 的全生命周期：

```
/speckit.constitution  → 项目原则
/speckit.specify       → 需求规格
/speckit.plan          → 技术方案
/speckit.tasks         → 任务拆分
/speckit.analyze       → 跨产物一致性
/speckit.checklist     → "unit tests for English"
/speckit.implement     → 执行
/speckit.converge      → 漂移检测（spec vs 实现）
/speckit.clarify       → 反问澄清
```

wit-app 已经做了一半（`specify` / `plan` / `tasks` / `clarify` / `implement`），但 **`analyze` 不连测试、`checklist` 写错地方、`converge` 完全缺失**。

---

## 2. spec-kit 命令 × wit-app 能力映射

| spec-kit 命令 | wit-app 现状 | 缺口 | 本设计对应章节 |
|---|---|---|---|
| `/speckit.constitution` | `projectAnalyses.report`（项目基因） | ✓ 已覆盖 | — |
| `/speckit.specify` | `requirement` + `analyze` + `clarify` + BDD 确认单 | ✓ 已覆盖 | — |
| `/speckit.plan` | `compile`（与 tasks 混在一起） | 部分（无独立 plan 实体） | §4 数据模型不变，保留混合 |
| `/speckit.tasks` | `compile` 输出的 tasks 数组 | ✓ 已覆盖 | — |
| `/speckit.analyze` | `consistencyPrompt` | **✗ 不连测试用例**，**无重试**，**无机器校验** | §6 + §7 |
| `/speckit.checklist` | `testCasePrompt` | **✗ 写错地方**（jsonb 而非 testCases 表） | §8 |
| `/speckit.implement` | 本地 Scheduler + cursor 指令 | ✓ 已覆盖 | — |
| `/speckit.converge` | **完全缺失** | **✗ 实施后无漂移检测** | §9 |
| `/speckit.clarify` | `clarify` 流程 + `conversations` | ✓ 已覆盖 | — |

**核心结论**：wit-app 的spec-kit 命令覆盖率 ≈ 6/9（67%），但缺的 3 个（`analyze` 升级 / `checklist` 落地 / `converge`）恰恰是"让 spec 可执行"的关键链条。

---

## 3. 目标架构

```
┌──────────────────── 需求侧（已有） ────────────────────┐
│ requirement → analyze → clarify → BDD 确认单           │
│              ↓                                         │
│      【新增】specItems 提取（解析 BDD 为结构化条目）    │
│              ↓                                         │
│      【新增】specSnapshots（每次 compile 冻结快照）     │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌──────────── 编译侧（compile 流程升级） ────────────────┐
│  compile → tasks                                       │
│     │                                                  │
│     ├─【新增】机器校验（5 条规则，0 LLM 成本）          │
│     │     → machineReport                              │
│     │                                                  │
│     ├─ AI 校验（consistencyPrompt 升级）                │
│     │     → aiReport（含 issues）                       │
│     │                                                  │
│     └─【新增】自动重试链（≤2 次，注入 fix hints）       │
│         → consistencyRuns 历史                          │
│                                                        │
│  specLinks（traceability matrix，多对多）              │
│   specItem ↔ task ↔ testCase ↔ defect                  │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌──────── 测试侧（testCases 表升级为唯一入口） ──────────┐
│  AI 生成 testCases → 写入 testCases 表（status=draft）  │
│  人工确认 → status=active                               │
│  testRun 执行 → 失败一键转 defect                       │
│  defect 关闭 → 【触发】converge 漂移检测                │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌──────── Converge（漂移检测，新增） ────────────────────┐
│  对比 specSnapshot 与 当前 (tasks + testCases + defects)│
│  → driftReport（scope creep / coverage gap / etc.）     │
│  → 触发 spec 版本升级或回归测试                          │
└────────────────────────────────────────────────────────┘
```

---

## 4. 数据模型变更

### 4.1 新增表（4 张）

#### 4.1.1 `spec_items` — 结构化规格条目

把 BDD 确认单 + clarify 答复解析成可机器校验的条目。每条 spec_item 是一个原子化的验收点。

```sql
CREATE TABLE spec_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id  uuid NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  kind            text NOT NULL,  -- functional | non_functional | constraint | scenario
  code            text NOT NULL,  -- 业务编号 SI-001, 同 requirement 内唯一
  title           text NOT NULL,
  description     text NOT NULL,
  acceptance_criteria text[],      -- 该条 spec_item 自带的验收点
  source          text NOT NULL DEFAULT 'user',  -- user | clarify | inferred
  source_ref      text,            -- 来自哪次 clarify/conversation
  status          text NOT NULL DEFAULT 'active',  -- active | superseded | dropped
  supersedes_id   uuid REFERENCES spec_items(id) ON DELETE SET NULL,  -- 版本演进链
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_spec_items_requirement ON spec_items(requirement_id);
CREATE UNIQUE INDEX uq_spec_items_req_code ON spec_items(requirement_id, code);
```

#### 4.1.2 `spec_snapshots` — 规格快照（用于 converge）

每次 compile 时冻结一份 spec 全量快照，后续 converge 用此快照对比实现状态。

```sql
CREATE TABLE spec_snapshots (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id  uuid NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  version         integer NOT NULL,  -- 从 1 递增
  trigger         text NOT NULL,     -- compile | manual | converge
  spec_items      jsonb NOT NULL,    -- 冻结的 spec_items 数组
  tasks_summary   jsonb NOT NULL,    -- 冻结的 tasks 标题/验收
  bdd_summary     text,              -- 冻结的 BDD 确认单
  machine_report  jsonb,             -- 当时机器校验报告
  ai_report       jsonb,             -- 当时 AI 校验报告
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_spec_snapshots_req ON spec_snapshots(requirement_id, version);
```

#### 4.1.3 `spec_links` — 可追溯矩阵

多对多关联，把 spec_item × task × test_case × defect 串起来。机器校验和 converge 的查询基础。

```sql
CREATE TABLE spec_links (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  requirement_id  uuid NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  spec_item_id    uuid REFERENCES spec_items(id) ON DELETE CASCADE,
  task_id         uuid REFERENCES tasks(id) ON DELETE CASCADE,
  test_case_id    uuid REFERENCES test_cases(id) ON DELETE CASCADE,
  defect_id       uuid REFERENCES defects(id) ON DELETE CASCADE,
  link_type       text NOT NULL,  -- implements | verifies | discovers | drifts_from
  evidence        text,           -- 为什么建立这条 link（AI 填，人工可改）
  created_by      text NOT NULL DEFAULT 'ai',  -- ai | human
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_spec_links_project ON spec_links(project_id);
CREATE INDEX idx_spec_links_spec_item ON spec_links(spec_item_id);
CREATE INDEX idx_spec_links_task ON spec_links(task_id);
CREATE INDEX idx_spec_links_test_case ON spec_links(test_case_id);
```

#### 4.1.4 `consistency_runs` — 一致性校验历史

每次 AI 校验（含重试）独立一行，把当前嵌在 `outputs.cursorInstructions` 里的报告抽出来。

```sql
CREATE TABLE consistency_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requirement_id  uuid NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  output_id       uuid REFERENCES outputs(id) ON DELETE CASCADE,
  snapshot_id     uuid REFERENCES spec_snapshots(id) ON DELETE SET NULL,
  attempt_no      integer NOT NULL DEFAULT 1,  -- 重试序号
  trigger         text NOT NULL DEFAULT 'compile',  -- compile | retry | converge
  machine_report  jsonb,  -- 机器校验结果
  ai_report       jsonb,  -- AI 校验结果（issues/score/overall）
  fix_hints       jsonb,  -- 注入给下次重试的修复提示
  status          text NOT NULL DEFAULT 'running',  -- running | passed | warned | failed | aborted
  duration_ms     integer,
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz
);
CREATE INDEX idx_consistency_runs_req ON consistency_runs(requirement_id, created_at);
```

### 4.2 已有表的变更

| 表 | 变更 | 原因 |
|---|---|---|
| `tasks` | **保留** `testCases` jsonb 字段但标记 `@deprecated`；新增 `spec_item_ids uuid[]` 列 | 让 task 直接挂 spec_item，迁移期内 jsonb 兜底 |
| `test_cases` | 新增 `source text`（`ai_drafted` / `human` / `imported`）+ `last_run_status` 缓存 | 区分 AI draft 与人工用例 |
| `outputs` | 保留 `cursorInstructions` 内嵌的 `consistencyReport`，但**新增** `latest_consistency_run_id` 外键 | 向后兼容；新代码走 consistency_runs |

### 4.3 数据迁移策略

**不写一次性脚本**，用渐进迁移：

1. **Phase A-C 期间**：`tasks.testCases` jsonb 与 `test_cases` 表双写（AI 生成时同时写两处）
2. **Phase D**：UI 默认读 `test_cases` 表，jsonb 仅作 fallback
3. **Phase E 之后**：所有新代码只写 `test_cases`；老数据通过一次性回填脚本迁入（`metadata.migrated=true` 标记幂等）

---

## 5. 统一工作流（端到端）

```
┌─ 需求确认 ───────────────────────────────────────────────────┐
│  1. PM 提交 requirement                                       │
│  2. analyze → 业务摘要                                        │
│  3. clarify → 反问对话                                        │
│  4. PM 确认 BDD 确认单                                        │
│  5. 【新增】提取 spec_items（从 BDD + clarify 答复中）         │
│     → 人工 review / 编辑                                      │
└──────────────────────────────────────────────────────────────┘
                           ↓
┌─ 编译 ───────────────────────────────────────────────────────┐
│  6. compile → tasks（已有）                                   │
│  7. 【新增】冻结 spec_snapshot v1                             │
│  8. 【新增】机器校验：5 条规则同步跑（0 LLM 成本）             │
│  9. AI 校验（升级版 consistencyPrompt）                       │
│ 10. 【新增】若 failed：自动重试 ≤2 次（注入 fix hints）        │
│ 11. 写 consistency_runs + 生成 spec_links                     │
│ 12. 【新增】依据 spec_items + tasks 生成 testCases（写表）     │
└──────────────────────────────────────────────────────────────┘
                           ↓
┌─ 实施 ───────────────────────────────────────────────────────┐
│ 13. PM 下发任务到 Scheduler                                   │
│ 14. AI/人执行 → ai_completed                                  │
│ 15. 【已有】生成 cursor 指令                                  │
│ 16. 任务状态 → to_test                                        │
└──────────────────────────────────────────────────────────────┘
                           ↓
┌─ 测试 ───────────────────────────────────────────────────────┐
│ 17. testRun 执行                                              │
│ 18. 失败用例一键转 defect（spec_link: discovers）             │
│ 19. 全部通过 → requirement status = testing_passed            │
└──────────────────────────────────────────────────────────────┘
                           ↓
┌─ Converge（漂移检测） ───────────────────────────────────────┐
│ 20. 【新增】对比 spec_snapshot 与最终实现                     │
│ 21. 检测：scope creep / coverage gap / drift                  │
│ 22. 输出 driftReport                                          │
│ 23. 若 drift：升级 spec_snapshot v2 或发起回归                │
└──────────────────────────────────────────────────────────────┘
```

---

## 6. 机器校验层（新增，0 LLM 成本）

5 条确定性规则，在 compile 后**同步**执行（毫秒级），结果写入 `consistency_runs.machine_report`。

### 6.1 规则定义

| ID | 名称 | 检查内容 | 严重级 |
|---|---|---|---|
| M1 | acceptance_coverage | 每个 spec_item 的每条 acceptance_criteria 至少被 1 个 task 的 acceptanceCriteria 引用 | error |
| M2 | orphan_task | 每个 task 至少有 1 条 `spec_links` 关联到某 spec_item | warn |
| M3 | test_case_coverage | 每个 spec_item 至少关联 1 个 test_case | warn |
| M4 | cross_task_dependency | task 的 acceptanceCriteria 引用的"依赖任务 X"必须存在 | error |
| M5 | scope_creep_keyword | task 的 title/content 出现的名词性关键词若不在 spec_items 中，标记为可疑（用 stopwords 过滤） | warn |

### 6.2 实现位置

新建 [src/lib/spec/machine-validate.ts](src/lib/spec/machine-validate.ts)：

```typescript
export interface MachineValidationInput {
  specItems: SpecItem[];
  tasks: Task[];
  testCases: TestCase[];
  specLinks: SpecLink[];
}

export interface MachineValidationReport {
  rules: Array<{
    id: 'M1' | 'M2' | 'M3' | 'M4' | 'M5';
    passed: boolean;
    severity: 'error' | 'warn';
    findings: Array<{location: string; message: string}>;
  }>;
  summary: {errors: number; warns: number; total: number};
}

export function runMachineValidation(
  input: MachineValidationInput,
): MachineValidationReport;
```

### 6.3 与 AI 校验的关系

- 机器校验**先跑**，结果作为 AI 校验的输入（`machineFindings` 字段注入 prompt）
- 机器校验 0 成本，跑完立刻可见
- AI 校验**关注语义**（业务逻辑是否对齐），机器校验**关注结构**（覆盖矩阵）

---

## 7. AI 校验升级 + 自动重试链

### 7.1 `consistencyPrompt` 升级签名

```typescript
// 当前签名
consistencyPrompt(businessSummary: string, tasks: Task[])

// 升级签名
consistencyPrompt({
  businessSummary: string,
  specItems: SpecItem[],          // 新增：结构化 spec
  tasks: Task[],
  testCases: TestCase[],           // 新增：参与校验
  machineReport: MachineValidationReport,  // 新增：机器校验结果
  fixHints?: ConsistencyIssue[],   // 新增：上次重试的 issues
})
```

### 7.2 重试链流程

```
attempt 1：
  - 跑机器校验 → machineReport
  - 跑 AI 校验（无 fixHints）→ aiReport
  - 若 aiReport.overall == 'pass' → 写 consistency_runs，结束
  - 若 'warn' 或 'fail' → 进入 attempt 2

attempt 2（注入 fixHints = attempt 1 的 issues）：
  - 机器校验（同上）
  - AI 校验（带 fixHints，prompt 要求"针对以下 issues 重点修复"）→ aiReport
  - 若 pass → 结束
  - 否则 → attempt 3（同上）

attempt 3（上限）：
  - 同 attempt 2
  - 无论结果都结束，status = 'failed' 或 'warned'
  - UI 显示 "AI 已重试 2 次仍未通过，建议人工介入"
```

### 7.3 重试成本控制

- 每次 AI 校验约 2-5s，重试上限 2 次意味着 compile 最坏多 10s
- 失败计数写 `outputs.metadata.retryStats`，便于后续分析 prompt 质量
- 用户可在 settings 关闭自动重试（保留单次校验）

---

## 8. 测试生命周期串联（解决"AI 用例进不了表"问题）

### 8.1 当前问题

`POST /api/tasks/[id]/test-cases` 的实现（[route.ts:83-90](src/app/api/tasks/[id]/test-cases/route.ts#L83-L90)）：

```typescript
await db
  .update(tasks)
  .set({testCases: normalized, ...})  // 只写 jsonb，不写 test_cases 表
```

### 8.2 修复方案

**改为双写**（迁移期）+ **后续切到只写表**：

```typescript
// 新增：把 AI 生成的用例写入 test_cases 表（status='draft'）
const insertedCases = await db
  .insert(testCases)
  .values(
    normalized.map((tc, i) => ({
      projectId: task.projectId,
      requirementId: output.requirementId,  // 从 task.outputId 反查
      taskId: task.id,
      caseNo: `TC-${taskCaseSeq}-${i + 1}`,  // 业务编号
      title: tc.title,
      type: 'functional',
      priority: 'p2',
      steps: tc.steps.split('\n').map((s) => ({action: s})),
      expectedResult: tc.expected,
      status: 'draft',
      source: 'ai_drafted',
      creatorId: task.creatorId,
    })),
  )
  .returning();

// 同时建立 spec_links：spec_item × test_case
await db.insert(specLinks).values(
  insertedCases
    .filter((c) => tcToSpecItemId[c.id])
    .map((c) => ({
      projectId: task.projectId,
      requirementId: output.requirementId,
      specItemId: tcToSpecItemId[c.id],
      testCaseId: c.id,
      linkType: 'verifies',
      createdBy: 'ai',
    })),
);

// 兼容期：仍写一份到 tasks.testCases jsonb（后续 Phase E 移除）
await db.update(tasks).set({testCases: normalized, ...});
```

### 8.3 测试状态机

```
draft（AI 生成）
   ↓ 人工 review
active（已确认）
   ↓ testRun 执行
passed / failed / blocked
   ↓ failed 一键转
defect(open)
   ↓ 修复
defect(resolved)
   ↓ 回归
active（重新进入执行池）
```

---

## 9. Converge（漂移检测，全新增）

### 9.1 触发时机

- 手动触发：需求详情页"检测漂移"按钮
- 自动触发：所有 tasks 进入 `done` 状态 / defect 全部关闭

### 9.2 检测维度

| 维度 | 检查 | 严重级 |
|---|---|---|
| D1 scope_creep | 实施期新增的 task 未在 spec_snapshot.tasks_summary 中 | warn |
| D2 coverage_gap | spec_snapshot 中 spec_item 在最终 test_cases 中无 link | warn |
| D3 spec_drift | BDD 确认单的关键名词在 cursor 指令中未被实现 | error |
| D4 unclosed_defects | requirement 关联的 defects 中有未关闭 | error |
| D5 test_decay | test_cases 中 `last_run_status=failed` 的占比超过 30% | warn |

### 9.3 输出

`driftReports`（可考虑后续单独建表，或先入 `outputs.metadata.driftReport`）：

```typescript
interface DriftReport {
  generatedAt: string;
  snapshotVersion: number;
  findings: Array<{
    code: 'D1' | 'D2' | 'D3' | 'D4' | 'D5';
    severity: 'error' | 'warn';
    location: string;
    detail: string;
    recommendation: string;  // 例如"升级 spec 至 v2 并补充 SI-007"
  }>;
  overall: 'healthy' | 'drifted' | 'critical';
}
```

### 9.4 处置

- `healthy`：需求 status → `delivered`
- `drifted`：弹窗显示 findings，提供"升级 spec 版本"按钮 → 创建 `spec_snapshots v2`，触发新一轮 compile
- `critical`：阻止 delivery，要求 PM 介入

---

## 10. UI 串联清单

| 页面 / 组件 | 当前状态 | 本设计改动 |
|---|---|---|
| 需求详情页 [src/app/requirements/[id]/...](src/app/requirements/[id]/) | 显示 BDD 确认单 | 新增"specItems"区块，展示提取的结构化条目，可编辑 |
| 编译结果页 [src/components/output/...](src/components/output/) | 显示 consistency report 卡片 | 升级为"双报告"（机器+AI）+ 重试按钮 + 点击 issue 跳转 specItem/task |
| [src/components/output/consistency-report.tsx](src/components/output/consistency-report.tsx) | 纯展示 | 加 "Retry with fix hints" 按钮、"View machine report" 折叠区 |
| 任务详情页 | 显示 `tasks.testCases` jsonb 表格 | 改为读 `test_cases` 表；"从验收标准生成"按钮直接写表 + 建 spec_link |
| 测试中心 | 已存在 testRuns/defects 视图 | 失败用例加"转 defect"按钮，自动建 spec_link |
| 需求详情页 | 无漂移入口 | 新增"检测漂移"按钮 + driftReport 卡片 |
| 项目设置 | 无 spec 视图 | 新增"Spec 历史"tab，列出 spec_snapshots 时间线 |

---

## 11. 分阶段实施计划

每个阶段独立可交付，互不阻塞已上线功能。

### Phase A：数据模型 + 机器校验骨架（1.5 人天）

- 新增 4 张表迁移（`0029_spec_kit_core.sql`）+ `_journal.json` 手工补
- schema.ts 声明 + 类型导出
- 实现 `src/lib/spec/machine-validate.ts`（5 条规则）
- 单元测试（覆盖率 ≥ 80%）

### Phase B：specItems 提取 + 快照（1.5 人天）

- 新增 prompt `extractSpecItemsPrompt(bddSummary, clarifyHistory)`
- compile 流程前插入 specItems 提取步骤
- 实现 specSnapshots 冻结逻辑
- 需求详情页加 specItems 编辑器

### Phase C：测试用例迁移到 testCases 表（1 人天）

- 改造 [src/app/api/tasks/[id]/test-cases/route.ts](src/app/api/tasks/[id]/test-cases/route.ts)：双写
- 任务详情页改读 test_cases 表
- 写一次性回填脚本（`scripts/migrate-tasks-testcases-to-table.ts`）

### Phase D：AI 重试链 + fix hints（1 人天）

- 升级 `consistencyPrompt` 签名
- compile 流程加重试循环（≤2 次）
- consistency-report.tsx 加重试 UI
- 写 consistency_runs 记录

### Phase E：Converge 漂移检测（1.5 人天）

- 新增 prompt `convergePrompt(specSnapshot, currentState)`
- 新建 `POST /api/requirements/[id]/converge`
- driftReport UI 卡片
- defect 全部关闭时自动触发

### Phase F：UI 串联 + 端到端测试（1.5 人天）

- spec_links 可视化（在 task/testCase 详情页显示关联）
- spec_snapshots 时间线 UI
- Playwright 端到端测试覆盖全链路

**合计：约 8 人天**（单人全职）；若两人并行（A+B+C / D+E+F）可压到 5 人天。

---

## 12. 风险清单

| # | 风险 | 阶段 | 缓解 |
|---|---|---|---|
| R1 | Drizzle `_journal.json` 漏补 | Phase A | 迁移后立即手工追加，参照 [[project_drizzle_migrations]] 模式 |
| R2 | specItems 提取的 AI 输出不稳（JSON 解析失败） | Phase B | 复用 [src/lib/repo/agent.ts:376-384](src/lib/repo/agent.ts#L376-L384) 的 try/catch + regex 容错 |
| R3 | 双写期数据不一致（jsonb vs 表） | Phase C | 双写事务包裹；UI 始终以表为 source of truth，jsonb 作 fallback |
| R4 | 重试链导致 compile 延迟（最坏 3 倍） | Phase D | settings 开关 + 默认重试上限 2 + UI 显示进度 |
| R5 | spec_links 错建（AI 关联错 spec_item） | Phase E | UI 允许人工编辑 link；confidence < 0.7 时不自动建 |
| R6 | Converge 误报（spec 文本与实现天然不完全字面对齐） | Phase E | 只对结构化字段（编号、验收点）做硬校验，文本相似度只 warn |
| R7 | 现有 `outputs.cursorInstructions` 内嵌 consistencyReport 格式兼容 | Phase D | 新代码读 consistency_runs，老代码读内嵌；双轨期 ≥ 4 周 |
| R8 | Next.js 16 破坏性变更 | 全部 | 严守 [AGENTS.md](AGENTS.md)：写代码前查 `node_modules/next/dist/docs/` |
| R9 | 测试用例生成 prompt 改造可能影响已有任务 | Phase C | 保留旧 prompt 入口；新 prompt 通过 feature flag 切换 |
| R10 | specSnapshots 表膨胀（每次 compile 都冻结） | Phase B | 单需求限制保留最近 10 个快照；老的归档到 cold storage |

---

## 13. 验收（端到端）

实施完成后按以下顺序验证：

1. **创建需求 → 走完 clarify → BDD 确认** → 自动提取 specItems 显示在页面
2. **触发 compile**：
   - 机器校验报告立刻显示（< 200ms）
   - AI 校验报告 2-5s 内显示
   - 故意制造 fail（删除某 spec_item）→ 验证自动重试触发 → 最终显示"重试 2 次未通过"
3. **任务详情页点"从验收标准生成测试用例"** → 用例进入 test_cases 表（draft）
4. **人工确认 draft → active** → testRun 执行 → 失败用例一键转 defect
5. **所有 tasks done + defect 关闭** → 自动触发 converge → driftReport 显示 healthy
6. **故意改 spec_items 后不重新 compile** → converge 报 D3 spec_drift

---

## 14. 不在本设计范围（明确排除）

- 不重写 `conversations` 表（保留双轨，参见 [enhancement-plan.md](docs/enhancement-plan.md) P0）
- 不引入 Anthropic SDK（继续走 DeepSeek/Qwen via OpenAI 兼容）
- 不做 spec 文本的 git-like 版本树（只用递增 version + supersedes_id）
- 不做跨需求的 spec 复用（每个需求独立 spec）
- 不替换 `consistencyPrompt` 的底层模型（仍用 `getTextClient()`）
