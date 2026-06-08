export interface WitProject {
  id: string;
  name: string;
  description: string | null;
  repoUrl: string | null;
  fileTree: string | null;
}

export interface WitRequirement {
  id: string;
  projectId: string;
  title: string;
  status: string;
  cursorInstructions: string | null;
  project?: WitProject;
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
  | "reviewing"
  | "done"
  | "failed";

export interface SchedulerJob {
  id: string;
  requirementId: string;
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
