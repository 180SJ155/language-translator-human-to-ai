import type {
  WitTask,
  ExecutionPlan,
  VerificationHarness,
  VerificationResult,
  LoopFeedback,
} from "../types.js";

/**
 * 上下文组装（Context Engineering）。
 *
 * 把「目标(acceptance) + 项目基因(fileTree) + Harness 命令 + 上一轮反馈」
 * 组装成给各 Agent 的提示。输出格式约束定义在 agents/*.md 中，这里只提供
 * 任务相关的上下文数据。
 */

export interface PrototypeRef {
  id: string;
  title: string;
  version: number;
  framework: string;
  filePath: string;
}

export function buildPlannerPrompt(
  task: WitTask,
  harness: VerificationHarness,
  prototypes: PrototypeRef[] = [],
): string {
  const parts = [`# 任务: ${task.title}\n`];

  if (task.cursorInstruction) {
    parts.push("## WIT 编译指令\n");
    parts.push(task.cursorInstruction);
    parts.push("");
  }

  const acceptance = formatAcceptance(task);
  if (acceptance) {
    parts.push("## 验收标准（必须全部满足，转化为可验证的 acceptance 项）\n");
    parts.push(acceptance);
    parts.push("");
  }

  if (prototypes.length > 0) {
    parts.push("## 参考原型（已下载到工作目录，按需 `cat` 阅读）\n");
    parts.push(
      "下列原型已挂在任务上作为参考资料。本节只列出标题/路径以节省 token；需要看具体实现时用 `cat <filePath>` 读取，不要把源码塞进回复。",
    );
    parts.push(
      prototypes
        .map((p) => `- ${p.title} (v${p.version}, ${p.framework}) → \`${p.filePath}\``)
        .join("\n"),
    );
    parts.push("");
  }

  if (task.project?.fileTree) {
    parts.push("## 项目目录结构\n");
    parts.push(task.project.fileTree.slice(0, 5000));
    parts.push("");
  }

  const harnessText = formatHarness(harness);
  if (harnessText) {
    parts.push("## 本项目的确定性验证命令（提交后会自动执行，务必让它们全绿）\n");
    parts.push(harnessText);
    parts.push("");
  }

  parts.push(
    "请根据以上信息制定编码执行计划。每个步骤的 acceptance 必须是可被上述验证命令客观检验的项。严格按照你的输出格式要求输出 JSON。",
  );
  return parts.join("\n");
}

export function buildImplementPrompt(
  task: WitTask,
  plan: ExecutionPlan,
  harness: VerificationHarness,
): string {
  const parts = [
    `# 执行计划: ${task.title}\n`,
    "请按以下计划编码：\n",
    JSON.stringify(plan, null, 2),
    "\n参考 keyFiles 中的文件了解项目风格，然后逐步实现 steps 中的每个步骤。",
  ];

  const harnessText = formatHarness(harness);
  if (harnessText) {
    parts.push("\n## 提交前自检（重要）\n");
    parts.push(
      "在你认为完成后，请用以下命令在本地自检并修复所有报错，确保它们全部通过后再结束：",
    );
    parts.push(harnessText);
  }

  return parts.join("\n");
}

/**
 * 反馈驱动的修复提示：把上一轮的「验证失败」或「评审意见」作为唯一目标。
 */
export function buildFixPrompt(
  task: WitTask,
  plan: ExecutionPlan,
  feedback: LoopFeedback,
  harness: VerificationHarness,
): string {
  const parts: string[] = [];

  if (feedback.kind === "verify") {
    parts.push(`# 修复验证失败: ${task.title}\n`);
    parts.push(
      "上一轮提交后，确定性验证（编译/类型检查/lint/测试）未通过。以下是真实报错，请定位并修复，直到验证全绿：\n",
    );
    parts.push("## 验证失败详情\n");
    parts.push(feedback.content);
  } else {
    parts.push(`# 审核修正: ${task.title}\n`);
    parts.push("代码已能通过验证，但评审发现以下问题，请只修改被指出的问题：\n");
    parts.push("## 评审意见\n");
    parts.push(feedback.content);
  }

  parts.push("\n## 原始执行计划（供参考）\n");
  parts.push(JSON.stringify(plan, null, 2));

  const harnessText = formatHarness(harness);
  if (harnessText) {
    parts.push("\n## 修复后请再次自检\n");
    parts.push(harnessText);
  }

  parts.push("\n请聚焦修复，不要重构未提及的代码。");
  return parts.join("\n");
}

export function buildReviewerPrompt(
  task: WitTask,
  diff: string,
  plan: ExecutionPlan,
  verification: VerificationResult[],
  options: { diffMaxChars?: number } = {},
): string {
  const diffMax = options.diffMaxChars ?? 30000;
  const acceptance = plan.steps.map((s) => ({ file: s.file, acceptance: s.acceptance }));

  const parts = [
    `# 代码审核: ${task.title}\n`,
    "## 确定性验证结果（已全绿，代码可编译可测试）\n",
    formatVerificationSummary(verification) || "（无验证步骤）",
    "\n## Git Diff\n",
    "```diff",
    diff.slice(0, diffMax),
    "```\n",
    "## 执行计划（验收标准参考）\n",
    JSON.stringify(acceptance, null, 2),
  ];

  const criteria = formatAcceptance(task);
  if (criteria) {
    parts.push("\n## 任务验收标准\n");
    parts.push(criteria);
  }

  parts.push(
    "\n验证已全绿，请聚焦代码质量、可维护性与是否满足验收标准，严格按照你的输出格式要求输出 JSON。",
  );
  return parts.join("\n");
}

// ── formatting helpers ─────────────────────────────────

export function formatAcceptance(task: WitTask): string {
  const criteria = task.acceptanceCriteria;
  if (!criteria || criteria.length === 0) return "";
  return criteria.map((c, i) => `${i + 1}. ${c.text}`).join("\n");
}

export function formatHarness(harness: VerificationHarness): string {
  if (!harness.detected || harness.steps.length === 0) return "";
  return harness.steps.map((s) => `- ${labelOf(s.kind)}: \`${s.command}\``).join("\n");
}

/** 把失败的验证步骤格式化为喂给 Agent 的反馈 */
export function formatVerifyFailures(results: VerificationResult[]): string {
  const failed = results.filter((r) => !r.passed && !r.skipped);
  if (failed.length === 0) return "（未捕获到具体报错，请检查构建产物）";

  return failed
    .map((r) => {
      const status = r.timedOut ? "超时" : `退出码 ${r.exitCode}`;
      return [
        `### ${labelOf(r.kind)}（${status}）`,
        `命令: \`${r.command}\``,
        "```",
        r.output.trim() || "（无输出）",
        "```",
      ].join("\n");
    })
    .join("\n\n");
}

/** 把评审问题格式化为喂给 Agent 的修复反馈 */
export function formatReviewIssues(review: {
  grade: string;
  issues: Array<{ file: string; line: number; severity: string; description: string; suggestion: string }>;
  summary: string;
}): string {
  const issues = (review.issues ?? []).filter((i) => i.severity !== "info");
  const list = issues
    .map((i) => `- ${i.file}:${i.line} [${i.severity}] ${i.description}\n  建议: ${i.suggestion}`)
    .join("\n");
  const parts = [`上一轮评审评级: ${review.grade}`];
  if (review.summary) parts.push(`评审总结: ${review.summary}`);
  if (list) parts.push(`\n需要修改的问题:\n${list}`);
  return parts.join("\n");
}

export function formatVerificationSummary(results: VerificationResult[]): string {
  return results
    .map((r) => {
      const mark = r.skipped ? "⏭️" : r.passed ? "✅" : "❌";
      return `- ${labelOf(r.kind)}: ${mark} (\`${r.command}\`)`;
    })
    .join("\n");
}

function labelOf(kind: string): string {
  const map: Record<string, string> = {
    install: "依赖安装",
    typecheck: "类型检查",
    lint: "Lint",
    build: "构建",
    test: "测试",
  };
  return map[kind] ?? kind;
}
