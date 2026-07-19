/**
 * 测试管理前端共享类型与枚举中文映射。
 *
 * 这些类型与 /api/test-cases、/api/test-runs、/api/defects、/api/testing/summary
 * 的真实响应字段一一对应；枚举的中文标签与配色在此集中维护，供各 Tab 复用。
 * 本文件为纯类型/常量与纯函数，不引入任何服务端依赖，可安全在客户端导入。
 */

// ── 枚举字面量 ─────────────────────────────────────────
export type TestCaseType =
  | "functional"
  | "api"
  | "ui"
  | "integration"
  | "e2e"
  | "performance"
  | "security";

export type Priority = "p0" | "p1" | "p2" | "p3";

export type TestCaseStatus = "draft" | "active" | "deprecated";

export type TestRunType = "manual" | "automated";

export type TestRunStatus = "pending" | "running" | "passed" | "failed" | "aborted";

export type TestRunCaseStatus =
  | "pending"
  | "running"
  | "passed"
  | "failed"
  | "blocked"
  | "skipped";

export type DefectSeverity = "critical" | "major" | "minor" | "trivial";

export type DefectStatus =
  | "open"
  | "in_progress"
  | "resolved"
  | "closed"
  | "reopened"
  | "rejected";

// ── 响应实体 ───────────────────────────────────────────
export interface TestStep {
  action: string;
  expected?: string;
}

export interface TestCaseListItem {
  id: string;
  caseNo: string;
  projectId: string;
  projectName: string | null;
  requirementId: string | null;
  requirementTitle: string | null;
  taskId: string | null;
  taskTitle: string | null;
  title: string;
  type: TestCaseType;
  priority: Priority;
  status: TestCaseStatus;
  preconditions: string | null;
  steps: TestStep[];
  expectedResult: string | null;
  creatorId: string | null;
  creatorName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TestCaseRelatedDefect {
  id: string;
  defectNo: string;
  title: string;
  severity: DefectSeverity;
  priority: Priority;
  status: DefectStatus;
  createdAt: string;
}

export interface TestCaseDetail extends TestCaseListItem {
  defects: TestCaseRelatedDefect[];
}

export interface TestRunListItem {
  id: string;
  projectId: string;
  projectName: string | null;
  name: string;
  version: string | null;
  type: TestRunType;
  status: TestRunStatus;
  triggeredById: string | null;
  triggeredByName: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  totalCount: number;
  passedCount: number;
  failedCount: number;
  blockedCount: number;
  skippedCount: number;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TestRunCaseItem {
  id: string;
  caseId: string;
  caseNo: string | null;
  caseTitle: string | null;
  caseType: TestCaseType | null;
  casePriority: Priority | null;
  status: TestRunCaseStatus;
  actualResult: string | null;
  executorId: string | null;
  executorName: string | null;
  executedAt: string | null;
  durationMs: number | null;
  errorMessage: string | null;
}

export interface TestRunDetail extends TestRunListItem {
  runCases: TestRunCaseItem[];
}

export interface DefectListItem {
  id: string;
  defectNo: string;
  projectId: string;
  projectName: string | null;
  requirementId: string | null;
  requirementTitle: string | null;
  taskId: string | null;
  taskTitle: string | null;
  testCaseId: string | null;
  testCaseNo: string | null;
  testCaseTitle: string | null;
  testRunId: string | null;
  testRunName: string | null;
  title: string;
  description: string | null;
  severity: DefectSeverity;
  priority: Priority;
  status: DefectStatus;
  reporterId: string | null;
  reporterName: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  resolution: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface DefectHistoryItem {
  id: string;
  fromStatus: DefectStatus | null;
  toStatus: DefectStatus;
  comment: string | null;
  actorId: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface DefectDetail extends DefectListItem {
  history: DefectHistoryItem[];
}

export interface TestingSummary {
  projectId: string;
  cases: {
    total: number;
    byStatus: Record<TestCaseStatus, number>;
    byType: Record<TestCaseType, number>;
    byPriority: Record<Priority, number>;
  };
  execution: {
    total: number;
    passed: number;
    failed: number;
    blocked: number;
    skipped: number;
    pending: number;
    running: number;
    passRate: number;
  };
  runs: {
    total: number;
    recent: SummaryRecentRun[];
  };
  defects: {
    total: number;
    open: number;
    byStatus: Record<DefectStatus, number>;
    openBySeverity: Record<DefectSeverity, number>;
  };
}

export interface SummaryRecentRun {
  id: string;
  name: string;
  type: TestRunType;
  status: TestRunStatus;
  version: string | null;
  triggeredByName: string | null;
  totalCount: number;
  passedCount: number;
  failedCount: number;
  blockedCount: number;
  skippedCount: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface ProjectOption {
  id: string;
  name: string;
}

export interface ProjectMember {
  id: string;
  username: string;
  email: string;
  skills: string[];
}

export interface RequirementOption {
  id: string;
  title: string;
}

export interface TaskOption {
  id: string;
  title: string;
}

// ── 中文标签与配色映射 ─────────────────────────────────
export interface Meta {
  label: string;
  cls: string;
}

export const TEST_CASE_TYPE_META: Record<TestCaseType, Meta> = {
  functional: {label: "功能", cls: "bg-blue-50 text-blue-600"},
  api: {label: "接口", cls: "bg-violet-50 text-violet-600"},
  ui: {label: "界面", cls: "bg-cyan-50 text-cyan-600"},
  integration: {label: "集成", cls: "bg-indigo-50 text-indigo-600"},
  e2e: {label: "端到端", cls: "bg-teal-50 text-teal-600"},
  performance: {label: "性能", cls: "bg-fuchsia-50 text-fuchsia-600"},
  security: {label: "安全", cls: "bg-rose-50 text-rose-600"},
};

export const PRIORITY_META: Record<Priority, Meta> = {
  p0: {label: "P0", cls: "bg-rose-50 text-rose-600"},
  p1: {label: "P1", cls: "bg-amber-50 text-amber-600"},
  p2: {label: "P2", cls: "bg-blue-50 text-blue-600"},
  p3: {label: "P3", cls: "bg-slate-100 text-slate-500"},
};

export const TEST_CASE_STATUS_META: Record<TestCaseStatus, Meta> = {
  draft: {label: "草稿", cls: "bg-slate-100 text-slate-600"},
  active: {label: "生效", cls: "bg-emerald-100 text-emerald-700"},
  deprecated: {label: "废弃", cls: "bg-zinc-100 text-zinc-500"},
};

export const TEST_RUN_TYPE_META: Record<TestRunType, Meta> = {
  manual: {label: "手动", cls: "bg-slate-100 text-slate-600"},
  automated: {label: "自动化", cls: "bg-violet-50 text-violet-600"},
};

export const TEST_RUN_STATUS_META: Record<TestRunStatus, Meta> = {
  pending: {label: "待执行", cls: "bg-slate-100 text-slate-600"},
  running: {label: "执行中", cls: "bg-blue-100 text-blue-700"},
  passed: {label: "通过", cls: "bg-emerald-100 text-emerald-700"},
  failed: {label: "失败", cls: "bg-rose-100 text-rose-700"},
  aborted: {label: "已中止", cls: "bg-amber-100 text-amber-700"},
};

export const TEST_RUN_CASE_STATUS_META: Record<TestRunCaseStatus, Meta> = {
  pending: {label: "待执行", cls: "bg-slate-100 text-slate-600"},
  running: {label: "执行中", cls: "bg-blue-100 text-blue-700"},
  passed: {label: "通过", cls: "bg-emerald-100 text-emerald-700"},
  failed: {label: "失败", cls: "bg-rose-100 text-rose-700"},
  blocked: {label: "阻塞", cls: "bg-amber-100 text-amber-700"},
  skipped: {label: "跳过", cls: "bg-zinc-100 text-zinc-500"},
};

export const DEFECT_SEVERITY_META: Record<DefectSeverity, Meta> = {
  critical: {label: "致命", cls: "bg-rose-100 text-rose-700"},
  major: {label: "严重", cls: "bg-orange-100 text-orange-700"},
  minor: {label: "一般", cls: "bg-slate-100 text-slate-600"},
  trivial: {label: "轻微", cls: "bg-blue-50 text-blue-600"},
};

export const DEFECT_STATUS_META: Record<DefectStatus, Meta> = {
  open: {label: "待处理", cls: "bg-slate-100 text-slate-600"},
  in_progress: {label: "处理中", cls: "bg-amber-100 text-amber-700"},
  resolved: {label: "已解决", cls: "bg-cyan-100 text-cyan-700"},
  closed: {label: "已关闭", cls: "bg-emerald-100 text-emerald-700"},
  reopened: {label: "重新打开", cls: "bg-rose-100 text-rose-700"},
  rejected: {label: "已拒绝", cls: "bg-zinc-100 text-zinc-500"},
};

// ── 枚举顺序（用于下拉/筛选，保持稳定顺序）────────────────
export const TEST_CASE_TYPE_ORDER: TestCaseType[] = [
  "functional",
  "api",
  "ui",
  "integration",
  "e2e",
  "performance",
  "security",
];

export const PRIORITY_ORDER: Priority[] = ["p0", "p1", "p2", "p3"];

export const TEST_CASE_STATUS_ORDER: TestCaseStatus[] = [
  "draft",
  "active",
  "deprecated",
];

export const DEFECT_SEVERITY_ORDER: DefectSeverity[] = [
  "critical",
  "major",
  "minor",
  "trivial",
];

export const DEFECT_STATUS_ORDER: DefectStatus[] = [
  "open",
  "in_progress",
  "resolved",
  "closed",
  "reopened",
  "rejected",
];

/** 批次内单条用例可记录的终态结果（执行时选择）。 */
export const RUN_CASE_RESULT_ORDER: TestRunCaseStatus[] = [
  "passed",
  "failed",
  "blocked",
  "skipped",
];

// ── 测试步骤文本解析 / 序列化 ───────────────────────────
const STEP_SEPARATOR = "=>";

/**
 * 把多行文本解析为 API 需要的步骤结构。
 * 每行格式：`操作 => 预期`，其中 `=> 预期` 可省略。空行忽略。
 */
export function parseStepsText(text: string): TestStep[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const idx = line.indexOf(STEP_SEPARATOR);
      if (idx >= 0) {
        const action = line.slice(0, idx).trim();
        const expected = line.slice(idx + STEP_SEPARATOR.length).trim();
        return expected.length > 0 ? {action, expected} : {action};
      }
      return {action: line};
    })
    .filter((step) => step.action.length > 0);
}

/** 把步骤结构序列化回多行文本，供编辑回填。 */
export function formatStepsText(steps: TestStep[]): string {
  return steps
    .map((step) =>
      step.expected ? `${step.action} ${STEP_SEPARATOR} ${step.expected}` : step.action,
    )
    .join("\n");
}
