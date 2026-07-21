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

### 4.1 新增表（5 张，v2 已纳入 C1-C5 修订）

> 所有新表统一约定：
> - **C1** 冗余 `project_id`，便于项目级 RLS / 查询 / 分区
> - **C2** 加 `deleted_at`，统一走软删除
> - **C4** 可编辑表加 `version`，乐观锁
> - 字段类型对齐 wit-app 现有 pgEnum 风格（不再用裸 `text` 承载枚举）

#### 4.1.1 `spec_items` — 结构化规格条目

把 BDD 确认单 + clarify 答复解析成可机器校验的条目。每条 spec_item 是一个原子化的验收点。

```sql
CREATE TABLE spec_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,   -- C1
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
  version         integer NOT NULL DEFAULT 1,   -- C4 乐观锁
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz                       -- C2 软删除
);
CREATE INDEX idx_spec_items_project ON spec_items(project_id);                    -- C1
CREATE INDEX idx_spec_items_requirement ON spec_items(requirement_id);
CREATE UNIQUE INDEX uq_spec_items_req_code ON spec_items(requirement_id, code)
  WHERE deleted_at IS NULL;                                                       -- C2 部分唯一索引
```

#### 4.1.2 `spec_snapshots` — 规格快照（用于 converge）

每次 compile 时冻结一份 spec 全量快照，后续 converge 用此快照对比实现状态。

```sql
CREATE TABLE spec_snapshots (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,   -- C1
  requirement_id  uuid NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  version         integer NOT NULL,  -- 从 1 递增
  trigger         text NOT NULL,     -- compile | manual | converge
  spec_items      jsonb NOT NULL,    -- 冻结的 spec_items 数组
  tasks_summary   jsonb NOT NULL,    -- 冻结的 tasks 标题/验收
  bdd_summary     text,              -- 冻结的 BDD 确认单
  machine_report  jsonb,             -- 当时机器校验报告
  ai_report       jsonb,             -- 当时 AI 校验报告
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz                       -- C2：快照极少删除，但保留合规兜底
);
CREATE INDEX idx_spec_snapshots_project ON spec_snapshots(project_id);              -- C1
CREATE INDEX idx_spec_snapshots_req ON spec_snapshots(requirement_id, version)
  WHERE deleted_at IS NULL;
-- 注意：spec_snapshots 永久保留（数据保留策略 §17.4），deleted_at 仅供合规兜底使用
```

#### 4.1.3 `spec_links` — 可追溯矩阵

多对多关联，把 spec_item × task × test_case × defect 串起来。机器校验和 converge 的查询基础。

> **M1 容量规划**：本表按 `project_id` 做 PostgreSQL 声明式分区（PARTITION BY LIST），单项目预估 60 万行/年。Defect 关闭 + 6 个月后归档到 `spec_links_archive`。

```sql
-- 分区主表
CREATE TABLE spec_links (
  id              uuid NOT NULL DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  requirement_id  uuid NOT NULL REFERENCES requirements(id) ON DELETE CASCADE,
  spec_item_id    uuid REFERENCES spec_items(id) ON DELETE CASCADE,
  task_id         uuid REFERENCES tasks(id) ON DELETE CASCADE,
  test_case_id    uuid REFERENCES test_cases(id) ON DELETE CASCADE,
  defect_id       uuid REFERENCES defects(id) ON DELETE CASCADE,
  link_type       text NOT NULL,  -- implements | verifies | discovers | drifts_from
  evidence        text,           -- 为什么建立这条 link（AI 填，人工可改）
  confidence      numeric(3,2) DEFAULT 1.00,   -- AI 建链的置信度，<0.7 不自动建
  created_by      text NOT NULL DEFAULT 'ai',  -- ai | human
  version         integer NOT NULL DEFAULT 1,  -- C4 乐观锁（允许人工编辑）
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  PRIMARY KEY (id, project_id)                   -- 分区键必须在 PK 中
) PARTITION BY LIST (project_id);

-- 每个项目一个分区（项目创建时由 trigger 自动建）
-- CREATE TABLE spec_links_p_<uuid> PARTITION OF spec_links FOR VALUES IN ('<uuid>');

CREATE INDEX idx_spec_links_project_type ON spec_links(project_id, link_type);
CREATE INDEX idx_spec_links_spec_item ON spec_links(spec_item_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_spec_links_task ON spec_links(task_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_spec_links_test_case ON spec_links(test_case_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_spec_links_defect ON spec_links(defect_id) WHERE deleted_at IS NULL;
```

> **分区管理**：在 `projects` 表的 INSERT trigger 中自动创建对应分区；项目归档时 detach 分区并迁移到 `spec_links_archive`。

#### 4.1.4 `consistency_runs` — 一致性校验历史

每次 AI 校验（含重试）独立一行，把当前嵌在 `outputs.cursorInstructions` 里的报告抽出来。

```sql
CREATE TABLE consistency_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,   -- C1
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
  -- M5 成本追踪
  tokens_in       integer NOT NULL DEFAULT 0,
  tokens_out      integer NOT NULL DEFAULT 0,
  cost_cny        numeric(10,4) NOT NULL DEFAULT 0,
  model_name      text,
  trace_id        text,   -- M2 tracing 串联（OpenTelemetry traceId）
  idempotency_key text,   -- M6 幂等键
  error           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  deleted_at      timestamptz   -- C2
);
CREATE INDEX idx_consistency_runs_project ON consistency_runs(project_id, created_at);   -- C1
CREATE INDEX idx_consistency_runs_req ON consistency_runs(requirement_id, created_at)
  WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_consistency_runs_idem
  ON consistency_runs(idempotancy_key)
  WHERE idempotancy_key IS NOT NULL AND deleted_at IS NULL;   -- M6 幂等
-- 保留期：90 天（§17.4），老的转冷存储或删除
```

#### 4.1.5 `audit_logs` — 审计日志（C3 合规必备）

记录 spec_items / spec_links / spec_snapshots / test_cases 等关键实体的所有人工与 AI 变更。

```sql
CREATE TABLE audit_logs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid REFERENCES projects(id) ON DELETE CASCADE,
  actor_id      uuid REFERENCES users(id) ON DELETE SET NULL,   -- 可空（系统操作）
  actor_type    text NOT NULL DEFAULT 'user',   -- user | system | ai
  entity_type   text NOT NULL,   -- spec_item | spec_link | spec_snapshot | test_case | task | defect | ...
  entity_id     uuid NOT NULL,
  action        text NOT NULL,   -- create | update | delete | restore | approve | reject
  before        jsonb,           -- 变更前快照
  after         jsonb,           -- 变更后快照
  ip            text,
  user_agent    text,
  request_id    text,            -- 链路追踪
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_project_entity
  ON audit_logs(project_id, entity_type, entity_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_id, created_at DESC);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at DESC);
-- 保留期：1 年（合规要求），可配置
```

> **写入策略**：通过统一的 `logAudit(ctx, action, before, after)` 工具在 API 层埋点。**异步写入**（Redis 队列 + 单独 worker）避免阻塞主事务；写入失败仅记 warning，不回滚业务。

### 4.2 已有表的变更

| 表 | 变更 | 原因 |
|---|---|---|
| `tasks` | **保留** `testCases` jsonb 字段但标记 `@deprecated`；新增 `spec_item_ids uuid[]` 列；新增 `version` 乐观锁 | 让 task 直接挂 spec_item，迁移期内 jsonb 兜底 |
| `test_cases` | 新增 `source text`（`ai_drafted` / `human` / `imported`）+ `last_run_status` 缓存 + `version` | 区分 AI draft 与人工用例 |
| `outputs` | 保留 `cursorInstructions` 内嵌的 `consistencyReport`，但**新增** `latest_consistency_run_id` 外键 + `metadata.specKitV2Enabled` | 向后兼容；新代码走 consistency_runs；M3 feature flag |
| `projects` | 新增 `metadata.specKitV2Enabled boolean` + `metadata.llmBudgetCnyMonth int` | M3 灰度开关 + M5 预算上限 |
| `users` | 新增 `metadata.roles jsonb`（项目级角色映射） | C5 RBAC |

### 4.3 数据迁移策略

**不写一次性脚本**，用渐进迁移：

1. **Phase A-C 期间**：`tasks.testCases` jsonb 与 `test_cases` 表双写（AI 生成时同时写两处，**事务包裹**）
2. **Phase D**：UI 默认读 `test_cases` 表，jsonb 仅作 fallback
3. **Phase E 之后**：所有新代码只写 `test_cases`；老数据通过一次性回填脚本迁入（`metadata.migrated=true` 标记幂等）
4. **历史 requirements 兼容**：Phase A 上线时已有 requirements 无 spec_items，compile 走 feature flag 降级为"仅 AI 校验"路径，不报错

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

---

## 15. 企业级评审反馈（第二轮）

> 评审视角：假设 wit-app 要交付给 500+ 人研发组织使用，单项目 1000+ 需求、10000+ 任务规模，需满足审计/合规/可观测性/灰度发布等企业级要求。
> 评审结论：**方向正确，但需补充 9 项关键设计 + 3 项工作量修正后方可启动实施**。

### 15.1 总体评价

| 维度 | 评分 | 说明 |
|---|---|---|
| 业务价值 | ✓ 良好 | 准确识别了三大孤岛问题，闭环设计合理 |
| 技术可行性 | ✓ 良好 | 复用现有架构，无大技术风险 |
| 数据模型 | ✗ **不合格** | 缺关键字段（project_id / 软删除 / 审计），无法支撑多租户与合规 |
| 可观测性 | ✗ **不合格** | 无 metrics / tracing / alerting 设计 |
| 运维与发布 | ✗ **不合格** | 无灰度 / 回滚 / feature flag |
| 工作量估计 | ✗ **偏激进** | 8 人天缺测试/文档/灰度，实际需 13-15 人天 |

### 15.2 Critical 问题（阻断实施，必须先修）

#### C1 — `spec_items` / `spec_snapshots` / `consistency_runs` 缺 `project_id`

**问题**：§4.1 三张新表只挂 `requirement_id`，未冗余 `project_id`。

**对比**：[testCases 表](src/lib/db/schema.ts#L791-L835) 同时挂 `projectId + requirementId + taskId`，是项目内多租户隔离的标准做法。

**影响**：
- 项目级查询必须先 JOIN `requirements` 才能拿到 `project_id`，性能差
- 后续若要加行级安全（RLS）或项目级权限控制，无法直接基于 `project_id` 落地
- 与 wit-app 现有所有业务表的字段约定不一致

**修复**：三张表都加 `project_id NOT NULL REFERENCES projects(id) ON DELETE CASCADE` + 索引。

#### C2 — 全部新表缺软删除（`deleted_at`）

**问题**：4 张新表都是物理删除。

**对比**：wit-app 现有表如 `requirements/outputs/tasks` 物理删除，但 `testCases` 在企业实践中常要求软删除（审计、误删恢复、GDPR）。

**影响**：
- spec_item 被误删 → 所有 spec_link、历史 consistency_run 失去上下文
- spec_snapshot 删除 → 无法回溯历史漂移
- 合规审计无法满足"数据可恢复"要求

**修复**：所有新表加 `deleted_at timestamptz`，删除走 `UPDATE ... SET deleted_at = now()`；查询统一加 `WHERE deleted_at IS NULL`。可通过 Drizzle 的 `$isDeleted()` 软删除扩展统一处理。

#### C3 — 缺审计日志表 `audit_logs`

**问题**：spec_items / spec_links / spec_snapshots 都允许人工编辑，但设计里没有任何"谁改了什么"的记录。

**影响**：
- 企业合规（SOC2 / ISO 27001 / 等保）强制要求审计关键数据变更
- 出问题时无法追溯责任
- 多人协作时改动冲突无法定位

**修复**：新增 `audit_logs` 表：

```sql
CREATE TABLE audit_logs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id    uuid REFERENCES projects(id) ON DELETE CASCADE,
  actor_id      uuid REFERENCES users(id),
  entity_type   text NOT NULL,  -- spec_item | spec_link | test_case | ...
  entity_id     uuid NOT NULL,
  action        text NOT NULL,  -- create | update | delete | restore
  before        jsonb,
  after         jsonb,
  ip            text,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_logs_project_entity ON audit_logs(project_id, entity_type, entity_id);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_id, created_at);
```

通过统一的 `logAudit()` 工具在 API 层埋点（不污染业务代码）。

#### C4 — 缺并发控制（乐观锁）

**问题**：多个 PM 同时编辑同一 spec_item 时，后写覆盖先写，无任何提示。

**影响**：
- 团队协作场景下数据丢失
- spec_snapshot 与 spec_item 不一致

**修复**：所有可编辑表加 `version integer NOT NULL DEFAULT 1`，UPDATE 时 `WHERE id = ? AND version = ?`，受影响行数 = 0 时返回 409 Conflict。

#### C5 — 缺 RBAC 鉴权设计

**问题**：设计里 6 个新端点（`/api/spec-items/*`、`/api/requirements/[id]/converge` 等）未提及权限控制。

**影响**：
- 任意登录用户可改任意项目的 spec
- 离职员工凭旧 token 可继续操作
- 跨部门项目互相可见

**修复**：在 Phase A 增加 `requirePermission('spec:edit', projectId)` 中间件；角色矩阵：
- `spec:read` — 项目所有成员
- `spec:edit` — PM / Architect
- `spec:approve` — 项目 owner
- `converge:trigger` — QA Lead / PM

### 15.3 Major 问题（影响生产质量，需在 Phase 内修）

#### M1 — `spec_links` 表容量规划缺失

**问题**：spec_links 是多对多矩阵，单项目 1000 需求 × 20 spec_items/req × 30 tasks/req = 60 万行/项目。10 个项目就是 600 万行，JOIN 查询会变慢。

**修复**：
- 按 `project_id` 做 PostgreSQL 声明式分区（PARTITION BY LIST (project_id)）
- 加复合索引 `(project_id, link_type, entity_id)`
- 设计数据保留策略：defect 关闭 + 6 个月后归档（移到 `spec_links_archive`）

#### M2 — 可观测性设计为零

**问题**：retry 链 + 机器校验 + AI 校验是关键链路，但设计里没有：
- metrics（attempt 次数分布、AI 校验耗时 P99、机器校验规则触发率）
- tracing（一次 compile 跨 3-5 个 AI 调用，需要 trace 串联）
- alerting（AI 校验失败率 > 10% 应告警）

**修复**：Phase A 加入 `src/lib/observability/metrics.ts`，定义 Prometheus 兼容计数器；Phase D 在重试链路埋 OpenTelemetry trace；Phase E 配置 Grafana 告警规则。

#### M3 — 缺灰度发布 / Feature Flag

**问题**：Phase B 上线后所有项目立刻启用 specItems 提取，若 prompt 有 bug 会影响所有 compile。

**修复**：所有新逻辑走 `metadata.specKitV2Enabled` flag（项目级），先在 1-2 个试点项目启用，1-2 周后全量。Phase A 提供 `isSpecKitV2Enabled(projectId)` 工具函数。

#### M4 — 缺回滚预案

**问题**：每个 Phase 都说"独立可交付"，但没说**怎么回滚**。

**修复**：每个 Phase 必须配套：
- DB 迁移是否可逆（DROP 是否安全？已有数据怎么办？）
- Feature flag 关闭后旧路径是否仍可用
- 监控指标阈值（多少错误率触发自动回滚）

#### M5 — 成本控制不足

**问题**：retry 链最坏情况单次 compile 调 3 次 AI 校验 + 1 次 specItems 提取 + 1 次 testCase 生成 = 5 次 LLM 调用。日均 100 次 compile → 500 LLM 调用 → 1000+ RMB/天。

**修复**：
- `consistency_runs` 加 `tokens_in / tokens_out / cost_cny` 字段
- 设项目级月度预算上限（如 500 RMB/月）
- 超预算时降级为"仅机器校验"，跳过 AI 校验

#### M6 — 缺 Idempotency Key 支持

**问题**：AI 生成测试用例的 API，网络抖动重试时会生成两份。

**修复**：所有"生成类"API 支持 `Idempotency-Key` HTTP 头，5 分钟内同 key 返回缓存结果（参考 Stripe）。

#### M7 — 缺分页策略

**问题**：`GET /api/spec-items?requirementId=...` 可能返回上百条，未限定分页。

**修复**：所有列表 API 强制 `limit/offset`，默认 limit=50，最大 limit=200。

### 15.4 Minor 问题（建议补充）

#### m1 — 命名/类型不一致

设计里 `spec_items.kind` / `spec_items.status` / `spec_links.link_type` 都用 `text`，但 wit-app 现有同类字段用 `pgEnum`（如 [testCaseTypeEnum](src/lib/db/schema.ts#L719)）。统一改为 pgEnum 更安全。

#### m2 — 缺国际化

错误消息全中文，但企业级产品通常需要 i18n。建议所有用户可见字符串走 `src/lib/i18n/messages.ts` 统一管理。

#### m3 — 测试策略单薄

只说"单元测试 80% + Playwright E2E"。企业级应补充：
- **契约测试**：API schema 用 OpenAPI 描述 + 自动生成 mock
- **性能压测**：spec_links 100 万行的 JOIN 性能基线
- **故障注入**：故意让 LLM 调用失败，验证 retry 链
- **Prompt 快照测试**：prompt 改动用 git diff 评审

#### m4 — 缺数据保留策略

未定义 spec_snapshots / consistency_runs 的保留期。建议：
- consistency_runs：保留 90 天，老的转冷存储
- spec_snapshots：永久（量小且关键）
- audit_logs：保留 1 年（合规要求）

#### m5 — 缺 OpenAPI / API 文档

新增 6+ 个端点，应在 `docs/api/` 下维护 OpenAPI 规范，便于前端/第三方集成。

#### m6 — 缺 Runbook

新流程上线后，运维需要操作手册（如"consistency_runs 表满怎么办""AI 校验超时如何手动重试"）。

### 15.5 修订后的工作量（13-15 人天）

| Phase | 原估 | 修订 | 增量原因 |
|---|---|---|---|
| A 数据模型 + 机器校验 | 1.5d | **2.5d** | +project_id / +软删除 / +audit_logs / +RBAC / +metrics 基础设施 |
| B specItems 提取 + 快照 | 1.5d | **2d** | +i18n / +prompt 测试 |
| C 测试用例迁移 | 1d | **1.5d** | +双写事务边界 / +回填脚本幂等性 |
| D AI 重试链 | 1d | **2d** | +tracing / +成本统计 / +idempotency |
| E Converge | 1.5d | **2d** | +告警规则 / +灰度 |
| F UI + 端到端 | 1.5d | **2.5d** | +契约测试 / +压测 / +runbook |
| **合计** | **8d** | **12.5d** | +56% |
| 灰度观察期（不阻塞） | — | +1w | 1-2 个项目灰度 |

**建议**：按修订后的 12.5d 排期，两人并行可压到 7-8 个工作日。

### 15.6 必须先修才能启动 Phase A 的 3 件事

1. **数据模型修订**：把 C1（project_id）/ C2（软删除）/ C4（乐观锁）三个字段加到 §4 所有新表 DDL，并产出 `0029_spec_kit_core.sql`（v2）
2. **RBAC 矩阵**：与产品/安全对齐 §15.3-C5 的角色定义
3. **可观测性基线**：确定 metrics 后端（Prometheus? 内置 counters?）+ tracing 方案（OTel?），否则 Phase D 上线后无法定位 retry 链异常

### 15.7 风险清单补充

在 §12 风险清单基础上追加：

| # | 风险 | 阶段 | 缓解 |
|---|---|---|---|
| R11 | spec_links 表爆炸导致 JOIN 慢 | Phase A+E | 按 project_id 分区 + 6 个月归档 |
| R12 | LLM 成本失控 | Phase D | 项目级月度预算 + 超限降级 |
| R13 | 多 PM 并发编辑覆盖 | Phase B | 乐观锁 + 409 Conflict |
| R14 | Feature flag 关闭后历史数据失效 | 全部 | flag 仅控制新代码路径，旧路径至少保留 8 周 |
| R15 | 审计日志写入失败导致业务回滚 | Phase A | audit_logs 写入异步，不阻塞主事务 |
| R16 | LLM 供应商抖动导致 compile 大面积失败 | Phase D | retry 链只针对 AI 校验；compile 主流程不依赖 AI 可用 |
| R17 | spec_items 提取结果质量参差 | Phase B | UI 强制人工 review 后才进入 compile |

---

## 16. 评审结论与建议

### 16.1 结论

设计**业务方向正确**，但**工程化深度不足**，需补强后方可进入实施。

### 16.2 推荐路径

**推荐路径 A（保守，推荐企业级）**：先做 §15.6 的 3 件修订，再启动 Phase A；按修订后的 12.5d 排期。

**推荐路径 B（激进，仅适合内部小范围试点）**：按原 8d 推进，但限定 1 个非核心项目灰度，3 个月后再决定是否全量。

### 16.3 决策点

需用户确认：
1. **数据保留**：spec_snapshots / consistency_runs / audit_logs 的保留期是否符合内部合规要求？
2. **RBAC**：§15.3-C5 的角色矩阵是否覆盖了实际组织结构？
3. **可观测性栈**：wit-app 是否已有 metrics/tracing 基础设施？没有的话 Phase A 要扩 +1d 搭建
4. **灰度策略**：能否接受 1-2 个项目先试用 1-2 周再全量？
5. **预算上限**：项目级 LLM 月度预算建议值（500 RMB? 1000 RMB?）

---

## 17. 修订补充（企业级落地配套）

> 用户在评审后未对 5 个决策点逐条回复，本章按"企业级保守默认"落地，后续如有调整再回填修订。

### 17.1 RBAC 角色矩阵（C5 落地）

#### 17.1.1 角色定义

| Role Key | 中文名 | 默认包含人员 | 说明 |
|---|---|---|---|
| `project_owner` | 项目负责人 | 项目创建者 / 被指定 owner | 项目级最高权限，含 approve |
| `spec:read` | 规格查阅者 | 项目所有成员 | 读 spec_items / snapshots / consistency_runs |
| `spec:edit` | 规格编辑者 | PM / Architect | 编辑 spec_items / spec_links |
| `spec:approve` | 规格审批者 | 项目 owner / Tech Lead | 确认 spec 冻结、approve snapshot |
| `task:edit` | 任务编辑者 | PM / 开发 | 编辑 task 详情、cursor 指令 |
| `task:dispatch` | 任务下发者 | PM / 项目 owner | 下发任务到 Scheduler |
| `test:edit` | 测试用例编辑者 | QA / 测试 | 编辑 test_cases / test_runs |
| `converge:trigger` | 漂移检测触发者 | QA Lead / PM | 触发 converge |
| `admin` | 系统管理员 | 平台运维 | 跨项目管理，仅平台层 |

#### 17.1.2 权限矩阵（操作 × 角色）

| 操作 | spec:read | spec:edit | spec:approve | task:dispatch | test:edit | converge:trigger | admin |
|---|---|---|---|---|---|---|---|
| GET spec_items | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| POST/PATCH spec_items | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ |
| Approve spec_snapshot | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ |
| POST compile | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ |
| POST retry consistency | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ |
| POST generate test cases | ✗ | ✓ | ✓ | ✗ | ✓ | ✗ | ✓ |
| POST converge | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✓ |
| DELETE spec_item (soft) | ✗ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ |
| Restore deleted | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✓ |

#### 17.1.3 实现位置

```typescript
// src/lib/auth/rbac.ts
export type Permission =
  | 'spec:read' | 'spec:edit' | 'spec:approve'
  | 'task:edit' | 'task:dispatch'
  | 'test:edit' | 'converge:trigger'
  | 'admin';

export async function requirePermission(
  permission: Permission,
  projectId: string,
): Promise<{userId: string}> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  const roles = await getUserProjectRoles(user.id, projectId);
  const allowed = roles.flatMap((r) => ROLE_PERMISSIONS[r] ?? []);
  if (!allowed.includes(permission) && !allowed.includes('admin')) {
    throw new ForbiddenError(`missing ${permission}`);
  }
  return {userId: user.id};
}

// 在 API route 中使用：
const {userId} = await requirePermission('spec:edit', projectId);
```

### 17.2 可观测性栈（M2 落地）

#### 17.2.1 默认方案（不依赖外部基础设施）

wit-app 目前**无** Prometheus / OTel 基础设施。Phase A 先用内置方案，避免 +1d 搭建成本：

| 层 | 方案 | 存储 | 查询 |
|---|---|---|---|
| Metrics | `src/lib/observability/counters.ts`（内存计数器 + 定期落库） | `metric_snapshots` 表（每分钟一行） | SQL 直接查，Grafana 可选接 Postgres |
| Tracing | `traceparent` HTTP header + `trace_id` 字段透传到所有日志/DB 记录 | structured logs（JSON）→ stdout | grep / Loki（可选） |
| Logging | `pino` 结构化日志（wit-app 已有） | stdout | docker logs / 云日志服务 |
| Alerting | DB 查询驱动的定时任务（每 5 分钟扫描） | 触发 webhook（飞书/钉钉） | 配置表 `alert_rules` |

#### 17.2.2 关键指标定义

| Metric | 类型 | 用途 |
|---|---|---|
| `compile.total` | counter | compile 调用次数 |
| `compile.duration_ms` | histogram | compile 耗时 P50/P95/P99 |
| `consistency_run.attempt_count` | counter | attempt_no 分布（1/2/3） |
| `consistency_run.ai_failed_total` | counter | AI 校验失败次数 |
| `consistency_run.tokens_total` | counter | token 消耗（in/out 分别） |
| `consistency_run.cost_cny_total` | counter | LLM 成本累计 |
| `machine_validation.rule_triggered{rule=M1\|M2\|...}` | counter | 各规则触发次数 |
| `spec_link.built_by{actor=ai\|human}` | counter | AI 建链 vs 人工建链比例 |
| `converge.drift_detected{severity=error\|warn}` | counter | 漂移检测命中率 |

#### 17.2.3 告警规则（默认）

| 规则 | 条件 | 动作 |
|---|---|---|
| AI 校验失败率高 | 1h 内 `ai_failed_total / total > 30%` | 飞书 webhook |
| LLM 成本超预算 | 项目当日 `cost_cny > budget/30 * 1.5` | 邮件 + 自动降级 |
| Converge drift 率高 | 24h 内 `severity=error > 5` | 飞书群通知 |
| audit_logs 写入失败 | 1h 内失败 > 10 次 | 触发运维介入 |

### 17.3 Feature Flag 与灰度策略（M3 落地）

#### 17.3.1 Flag 定义

```typescript
// src/lib/features/spec-kit-v2.ts
export async function isSpecKitV2Enabled(projectId: string): Promise<boolean> {
  const [project] = await db
    .select({metadata: projects.metadata})
    .from(projects)
    .where(eq(projects.id, projectId));
  return project?.metadata?.specKitV2Enabled === true;
}
```

#### 17.3.2 灰度路径

```
T+0：所有项目默认 specKitV2Enabled = false
     新逻辑全部走 isSpecKitV2Enabled 守卫，false 时降级到老路径

T+0 ~ T+7d：在 wit-app 内部测试项目开启
            监控 §17.2.3 告警

T+7d ~ T+14d：邀请 2-3 个种子客户项目开启
              收集反馈

T+14d ~ T+30d：开放给所有新创建项目（默认 true）
                老项目保持 false，PM 手动开启

T+30d+：所有项目开启（数据迁移完成后）
```

#### 17.3.3 降级原则

- `isSpecKitV2Enabled=false` 时，compile 走原路径（不提 specItems、不冻结 snapshot、不写 consistency_runs）
- 老路径至少保留 8 周（R14），保证可回滚
- UI 在 flag=false 时不显示新按钮（避免误操作）

### 17.4 数据保留策略（决策点 1 默认）

| 表 | 保留期 | 归档方式 | 删除策略 |
|---|---|---|---|
| `spec_items` | 永久（软删除） | — | 仅 deleted_at 标记，物理不删 |
| `spec_snapshots` | 永久 | — | 量小且关键，永久保留 |
| `consistency_runs` | 90 天 | 转冷存储表 `consistency_runs_archive` | 定时任务清理（保留 last 10 条/req） |
| `spec_links` | 6 个月（已结案） | 转冷存储表 `spec_links_archive` | defect 关闭后 6 个月迁移 |
| `audit_logs` | 1 年 | 转冷存储 `audit_logs_archive` | 1 年后迁移（合规要求至少 1 年） |

> 以上周期通过 `retention_policies` 配置表管理，可在运营后台调整。

### 17.5 LLM 成本控制（M5 + 决策点 5 默认）

#### 17.5.1 默认预算

- 项目级默认 `llmBudgetCnyMonth = 500`（RMB/月）
- 可在 `projects.metadata.llmBudgetCnyMonth` 覆盖
- 平台级硬上限 `2000`（防止配置错误）

#### 17.5.2 计费模型

```typescript
// 单次 LLM 调用成本（参考价，后续可调整）
const COST_TABLE = {
  deepseek: {in: 0.001 / 1000, out: 0.002 / 1000},   // RMB per token
  ryc:      {in: 0.002 / 1000, out: 0.004 / 1000},
};

function computeCostCny(model: string, tokensIn: number, tokensOut: number): number {
  const rate = COST_TABLE[model] ?? COST_TABLE.deepseek;
  return rate.in * tokensIn + rate.out * tokensOut;
}
```

#### 17.5.3 超预算行为

| 阶段 | 条件 | 行为 |
|---|---|---|
| 黄色预警 | 当月累计 ≥ 80% 预算 | PM 收到邮件 + UI 黄条提示 |
| 红色降级 | 当月累计 ≥ 100% 预算 | compile 跳过 AI 校验（仅机器校验），test case 不再生成 |
| 硬熔断 | 当月累计 ≥ 150% 预算 | 所有 AI 调用拒绝，UI 显示"请联系管理员调预算" |

### 17.6 Idempotency 实现（M6 落地）

```typescript
// 所有"生成类"API 支持 Idempotency-Key HTTP 头
// src/lib/http/idempotency.ts
export async function withIdempotency<T>(
  key: string | null,
  bucket: string,        // 'compile' | 'test_cases' | 'converge' | ...
  ttlMs: number,         // 默认 5 分钟
  fn: () => Promise<T>,
): Promise<T> {
  if (!key) return fn();

  const existing = await db
    .select()
    .from(idempotency_records)
    .where(and(
      eq(idempotency_records.key, key),
      eq(idempotency_records.bucket, bucket),
      gt(idempotency_records.expires_at, new Date()),
    ))
    .limit(1);

  if (existing[0]) return existing[0].result as T;

  const result = await fn();
  await db.insert(idempotency_records).values({
    key, bucket, result: result as any,
    expires_at: new Date(Date.now() + ttlMs),
  });
  return result;
}
```

```sql
CREATE TABLE idempotency_records (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key          text NOT NULL,
  bucket       text NOT NULL,
  result       jsonb NOT NULL,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, bucket)
);
CREATE INDEX idx_idem_expires ON idempotency_records(expires_at);
-- 定时清理任务每 10 分钟清理过期记录
```

### 17.7 分页规范（M7 落地）

所有列表 API 统一：

- `?limit=50&offset=0`（默认 50，最大 200）
- 响应头 `X-Total-Count` 返回总数（用于前端分页器）
- 响应头 `X-Has-More: true|false`（避免前端再算）
- 超过 `limit=200` 返回 400
- 时间倒序排列，避免分页漂移用 `?cursor=<id>` 替代 offset（Phase F 实施）

### 17.8 回滚预案（M4 落地）

每个 Phase 必须配套回滚 SOP：

| Phase | 回滚动作 | 数据影响 | 预估耗时 |
|---|---|---|---|
| A | 关闭 flag；新表保留 | 无（新表未用） | 5 分钟 |
| B | 关闭 flag；已有 spec_items 保留（作废） | 无 | 5 分钟 |
| C | 关闭 flag；双写期间已落 test_cases 的用例保留 | 无 | 5 分钟 |
| D | 关闭 flag；consistency_runs 历史保留 | 无 | 5 分钟 |
| E | 关闭 flag；已有 drift_report 保留 | 无 | 5 分钟 |
| F | UI 回退到旧版本（git revert） | 无 | 30 分钟（含重启） |

> 关键原则：**所有新逻辑必须通过 `isSpecKitV2Enabled` 守卫**，flag=false 时等同于未上线。DDL 变更保留在新表，不影响现有 schema。

### 17.9 更新后的工作量分摊（含本章配套）

| Phase | 原估 | 修订 v2 | 包含本章工作 |
|---|---|---|---|
| A | 1.5d | **3d** | +RBAC + 5 张表 + metrics 基础设施 + audit_logs worker |
| B | 1.5d | **2d** | +flag 守卫 |
| C | 1d | **1.5d** | +idempotency |
| D | 1d | **2d** | +tracing + 成本统计 + 超预算降级 |
| E | 1.5d | **2d** | +告警规则 + 保留策略任务 |
| F | 1.5d | **2.5d** | +契约测试 + 压测 + runbook |
| **合计** | **8d** | **13d** | — |

> 两人并行（A+B / C+D / E+F）可压到 7-8 个工作日 + 1 周灰度观察。
