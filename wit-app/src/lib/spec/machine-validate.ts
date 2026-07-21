/**
 * Machine validation: 5 deterministic rules over (specItems, tasks, testCases, specLinks).
 * Runs synchronously after compile, costs 0 LLM tokens.
 *
 * Rules:
 *   M1 acceptance_coverage  — every spec_item.acceptance_criteria must be referenced by ≥1 task
 *   M2 orphan_task          — every task must link to ≥1 spec_item
 *   M3 test_case_coverage   — every spec_item must link to ≥1 test_case
 *   M4 cross_task_dependency — task.acceptanceCriteria referencing "依赖任务 X" must find X in task list
 *   M5 scope_creep_keyword  — nouns in task titles not present in spec_items description are flagged
 */

export interface MachineValidationSpecItem {
  id: string;
  code: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
}

export interface MachineValidationTask {
  id: string;
  title: string;
  acceptanceCriteria: {text: string}[];
  specItemIds?: string[];
}

export interface MachineValidationTestCase {
  id: string;
  title: string;
}

export interface MachineValidationSpecLink {
  specItemId?: string | null;
  taskId?: string | null;
  testCaseId?: string | null;
}

export interface MachineFinding {
  location: string;
  message: string;
}

export interface MachineRuleResult {
  id: "M1" | "M2" | "M3" | "M4" | "M5";
  passed: boolean;
  severity: "error" | "warn";
  findings: MachineFinding[];
}

export interface MachineValidationReport {
  rules: MachineRuleResult[];
  summary: {errors: number; warns: number; total: number};
}

export interface MachineValidationInput {
  specItems: MachineValidationSpecItem[];
  tasks: MachineValidationTask[];
  testCases: MachineValidationTestCase[];
  specLinks: MachineValidationSpecLink[];
}

const CN_STOPWORDS = new Set([
  "的", "了", "和", "与", "或", "及", "在", "为", "是", "对", "可",
  "能", "应", "该", "需", "要", "并", "以", "按", "将", "由", "从",
  "到", "向", "中", "等", "由",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s,，。.;；:：!！?？()（）\[\]【】"'`/\\-]+/)
    .filter((t) => t.length >= 2 && !CN_STOPWORDS.has(t));
}

function checkAcceptanceCoverage(input: MachineValidationInput): MachineRuleResult {
  const findings: MachineFinding[] = [];
  const taskTexts = input.tasks
    .map((t) => `${t.title} ${t.acceptanceCriteria.map((c) => c.text).join(" ")}`)
    .join(" ");

  for (const item of input.specItems) {
    for (let i = 0; i < item.acceptanceCriteria.length; i++) {
      const criterion = item.acceptanceCriteria[i];
      const keyTokens = tokenize(criterion).slice(0, 4);
      const hit = keyTokens.length === 0 || keyTokens.some((tok) => taskTexts.includes(tok));
      if (!hit) {
        findings.push({
          location: `${item.code}.acceptance[${i}]`,
          message: `验收标准未被任何 task 引用：${criterion}`,
        });
      }
    }
  }

  return {
    id: "M1",
    passed: findings.length === 0,
    severity: "error",
    findings,
  };
}

function checkOrphanTask(input: MachineValidationInput): MachineRuleResult {
  const findings: MachineFinding[] = [];
  const linkedTaskIds = new Set(
    input.specLinks
      .filter((l) => l.taskId && l.specItemId)
      .map((l) => l.taskId as string),
  );

  for (const task of input.tasks) {
    const hasLink =
      linkedTaskIds.has(task.id) ||
      (task.specItemIds && task.specItemIds.length > 0);
    if (!hasLink) {
      findings.push({
        location: `task:${task.title}`,
        message: "task 未关联到任何 spec_item（孤儿任务）",
      });
    }
  }

  return {id: "M2", passed: findings.length === 0, severity: "warn", findings};
}

function checkTestCaseCoverage(input: MachineValidationInput): MachineRuleResult {
  const findings: MachineFinding[] = [];
  const itemsWithTests = new Set(
    input.specLinks
      .filter((l) => l.specItemId && l.testCaseId)
      .map((l) => l.specItemId as string),
  );

  for (const item of input.specItems) {
    if (!itemsWithTests.has(item.id)) {
      findings.push({
        location: item.code,
        message: "spec_item 未关联任何 test_case",
      });
    }
  }

  return {id: "M3", passed: findings.length === 0, severity: "warn", findings};
}

function checkCrossTaskDependency(input: MachineValidationInput): MachineRuleResult {
  const findings: MachineFinding[] = [];
  const taskTitles = new Set(input.tasks.map((t) => t.title));
  const depPattern = /(?:依赖|前置|完成)\s*[：:]?\s*(?:任务\s*)?[""「]?([^"",，。；;]+)[""」]?/g;

  for (const task of input.tasks) {
    const criteriaText = task.acceptanceCriteria.map((c) => c.text).join(" ");
    const titleAndCriteria = `${task.title} ${criteriaText}`;
    let match: RegExpExecArray | null;
    while ((match = depPattern.exec(titleAndCriteria)) !== null) {
      const referencedTitle = match[1].trim();
      if (referencedTitle && !taskTitles.has(referencedTitle)) {
        findings.push({
          location: `task:${task.title}`,
          message: `引用了不存在的依赖任务："${referencedTitle}"`,
        });
      }
    }
  }

  return {id: "M4", passed: findings.length === 0, severity: "error", findings};
}

function checkScopeCreep(input: MachineValidationInput): MachineRuleResult {
  const findings: MachineFinding[] = [];
  const specVocabulary = new Set(
    input.specItems.flatMap((item) => [
      ...tokenize(item.title),
      ...tokenize(item.description),
      ...item.acceptanceCriteria.flatMap(tokenize),
    ]),
  );

  for (const task of input.tasks) {
    const taskTokens = tokenize(task.title);
    const offSpecTokens = taskTokens.filter((tok) => !specVocabulary.has(tok));
    if (offSpecTokens.length >= 3) {
      findings.push({
        location: `task:${task.title}`,
        message: `task 标题出现 ${offSpecTokens.length} 个未在 spec 中出现的关键词：${offSpecTokens.slice(0, 5).join("、")}`,
      });
    }
  }

  return {id: "M5", passed: findings.length === 0, severity: "warn", findings};
}

export function runMachineValidation(
  input: MachineValidationInput,
): MachineValidationReport {
  const rules: MachineRuleResult[] = [
    checkAcceptanceCoverage(input),
    checkOrphanTask(input),
    checkTestCaseCoverage(input),
    checkCrossTaskDependency(input),
    checkScopeCreep(input),
  ];

  const errors = rules.filter((r) => !r.passed && r.severity === "error").length;
  const warns = rules.filter((r) => !r.passed && r.severity === "warn").length;

  return {
    rules,
    summary: {errors, warns, total: errors + warns},
  };
}
