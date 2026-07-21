export interface WitProject {
  id: string;
  name: string;
  description: string | null;
  repoUrl: string | null;
  fileTree: string | null;
}

/** 任务执行角色 — 决定选用哪个特化 Agent */
export type AgentRole = "frontend" | "backend" | "dba" | "test" | "fullstack";

export interface AcceptanceCriterion {
  text: string;
  done: boolean;
}

/** 关联原型 metadata（不含 source）。scheduler 拉到后用 prototypeId 调 GET /api/scheduler/prototypes/[id] 取 source 写到本地。 */
export interface WitPrototypeRef {
  id: string;
  title: string;
  framework: string;
  version: number;
  status: string;
  previewToken: string;
}

export interface WitTask {
  id: string;
  title: string;
  status: string;
  cursorInstruction: string | null;
  /** 执行角色（WIT 未下发时缺省为 fullstack） */
  role?: AgentRole | null;
  /** 验收标准 — Loop 的目标（WIT 未下发时按 cursorInstruction 执行） */
  acceptanceCriteria?: AcceptanceCriterion[] | null;
  project?: WitProject;
  /** 关联原型 ID 列表（由 WIT 在 task.metadata.prototypeIds 下发） */
  prototypeIds?: string[];
  /** 关联原型 metadata（同 prototypeIds，但带 title/version 等显示信息） */
  prototypes?: WitPrototypeRef[];
}

/** @deprecated Use WitTask instead — kept for backward compatibility */
export type WitRequirement = WitTask;

// ── Verification Harness ───────────────────────────────

export type VerificationStepKind =
  | "typecheck"
  | "lint"
  | "build"
  | "test";

export type Ecosystem =
  | "node"
  | "java-maven"
  | "java-gradle"
  | "python"
  | "unknown";

export interface VerificationStep {
  kind: VerificationStepKind;
  /** 完整命令行，交由 shell 执行 */
  command: string;
  timeoutMs: number;
}

export interface VerificationHarness {
  ecosystem: Ecosystem;
  /** node: pnpm | npm | yarn */
  packageManager?: string;
  /** 有序验证步骤（不含依赖安装） */
  steps: VerificationStep[];
  /** 依赖安装命令（首跑时执行），无则为空 */
  installCommand?: string;
  installTimeoutMs?: number;
  /** 是否成功探测到可用的验证步骤 */
  detected: boolean;
  /** 探测说明，用于日志与喂给 Agent */
  notes: string[];
}

export interface VerificationResult {
  kind: VerificationStepKind | "install";
  command: string;
  passed: boolean;
  skipped: boolean;
  timedOut: boolean;
  exitCode: number | null;
  durationMs: number;
  /** 截断后的合并 stdout+stderr */
  output: string;
}

// ── Loop Engineering ───────────────────────────────────

export interface LoopBudget {
  maxIterations: number;
  wallClockMs: number;
  /** 连续相同「进展签名」达到该次数则判定卡住并升级 */
  noProgressLimit: number;
}

export type FeedbackKind = "verify" | "review";

export interface LoopFeedback {
  kind: FeedbackKind;
  content: string;
}

export interface IterationRecord {
  iteration: number;
  agent: string;
  committed: boolean;
  commitHash: string;
  verification: VerificationResult[];
  verifyPassed: boolean;
  reviewGrade?: string;
  reviewSummary?: string;
  progressSignature: string;
}

export interface ExecutionPlan {
  title: string;
  steps: ExecutionStep[];
  risks: string[];
  keyFiles: string[];
  estimatedFiles: number;
}

export interface ExecutionStep {
  order: number;
  action: "create" | "modify" | "delete";
  file: string;
  description: string;
  dependencies: number[];
  acceptance: string;
}

export interface ReviewReport {
  grade: "A" | "B" | "C" | "D";
  issues: ReviewIssue[];
  summary: string;
}

export interface ReviewIssue {
  file: string;
  line: number;
  severity: "info" | "warning" | "error";
  description: string;
  suggestion: string;
}

export type JobStatus =
  | "pending"
  | "planning"
  | "executing"
  | "verifying"
  | "reviewing"
  | "done"
  | "failed";

export interface SchedulerJob {
  id: string;
  taskId: string;
  status: JobStatus;
  branchName: string | null;
  executionPlan: ExecutionPlan | null;
  reviewReport: string | null;
  reviewGrade: string | null;
  resultSummary: string | null;
  errorMessage: string | null;
  attemptCount: number;
  pushedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
