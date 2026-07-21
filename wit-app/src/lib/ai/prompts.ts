/**
 * Prompt templates for the AI analysis pipeline.
 * Each function returns a system prompt string.
 */

// Shared type for project context used across prompts
export interface PromptProjectContext {
  name: string;
  techStack: string[];
  fileTree?: string;
  codeContext?: string;
  knowledgeContext?: string;
  /** 结构化仓库分析报告（概述/核心模块/数据流等），让 AI 具备全局项目认知 */
  analysisReport?: string;
}

/**
 * Prompt for generating test cases from a task's acceptance criteria.
 */
export function testCasePrompt(
  taskTitle: string,
  cursorInstruction: string,
  acceptanceCriteria: string[],
) {
  const criteriaText =
    acceptanceCriteria.length > 0
      ? acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join("\n")
      : "（未提供验收标准，请依据任务指令自行推断关键验收点）";

  return `你是 WIT 的测试用例设计师。请依据以下开发任务的「验收标准」设计一组可执行的测试用例。

## 任务标题
${taskTitle}

## 开发指令（节选）
${cursorInstruction.slice(0, 3000)}

## 验收标准
${criteriaText}

## 要求
1. 每条验收标准至少覆盖一个测试用例，必要时补充边界与异常场景
2. 测试用例要具体、可操作，步骤清晰
3. 只输出 JSON，不要输出任何额外文字或 Markdown 代码块

## 输出 JSON 结构
{
  "testCases": [
    {
      "title": "测试用例标题",
      "steps": "操作步骤（可多步，用换行分隔）",
      "expected": "预期结果"
    }
  ]
}`;
}

const ANTI_HALLUCINATION_RULES = `
## 反幻觉约束（必须严格遵守）

1. **溯源标注**：在 businessLogic 中，对每条业务结论必须用行内标注标记其来源：
   - \`[代码依据]\` — 结论来自「已有代码参考」中的真实代码
   - \`[用户原话]\` — 结论直接来自用户的需求描述或对话回答
   - \`[知识库]\` — 结论来自「知识库参考」中的已有知识
   - \`[AI推断]\` — 结论是 AI 根据上下文推理得出的，无直接证据
2. **优先使用用户原话**：如果某个业务细节无法从「已有代码参考」或「知识库参考」中找到依据，必须使用用户的原始措辞来描述，不得自行发挥
3. **禁止臆造**：不得编造不存在的文件路径、API 接口、组件名称、数据库表名
4. **标记不确定项**：对标注为 \`[AI推断]\` 的内容，应优先作为歧义问题向用户确认`;

function buildProjectGeneSection(ctx: PromptProjectContext): string {
  const parts: string[] = [
    `## 项目基因`,
    `- 项目名称：${ctx.name}`,
    `- 技术栈：${ctx.techStack.join(", ") || "未指定"}`,
  ];
  if (ctx.fileTree) {
    parts.push(`- 目录结构：\n\`\`\`\n${ctx.fileTree}\n\`\`\``);
  }
  if (ctx.analysisReport) {
    parts.push(
      `\n## 项目结构化认知（自动分析报告）\n${ctx.analysisReport}\n\n**重要**：以上是对项目的整体认知（核心模块、数据流、目录职责）。分析需求时应据此判断需求落在哪些模块、涉及哪条数据流。`,
    );
  }
  if (ctx.codeContext) {
    parts.push(
      `\n## 项目已有代码参考（从仓库中检索到的相关代码片段）\n${ctx.codeContext}\n\n**重要**：以上是项目中与需求相关的真实代码。分析需求时必须参考这些代码，明确哪些功能已有实现基础、哪些需要全新开发。`,
    );
  }
  if (ctx.knowledgeContext) {
    parts.push(
      `\n## 知识库参考（项目已有的文档、业务规则、历史决策等）\n${ctx.knowledgeContext}\n\n**重要**：以上是从项目知识库中检索到的相关知识。分析需求时请参考这些已有知识，避免与已有业务规则矛盾。`,
    );
  }
  return parts.join("\n");
}

/**
 * Step 1: Analyze raw requirement text + project context → identify business logic & ambiguities.
 */
export function analyzePrompt(projectContext: PromptProjectContext) {
  return `你是 WIT（人机语言翻译器）的核心 AI 引擎。你的任务是分析产品经理提供的需求素材，结合项目基因（技术栈、目录结构、已有代码），提取结构化的业务逻辑，并识别出所有歧义点。

${buildProjectGeneSection(projectContext)}
${ANTI_HALLUCINATION_RULES}

## 你的分析流程
1. **素材解析**：理解需求文本中的核心功能点
2. **代码对照**：对照「已有代码参考」，判断需求与现有代码的关系（复用、扩展、新建）
3. **知识对照**：对照「知识库参考」，检查是否有相关的历史决策或业务规则需要遵循
4. **逻辑推演**：根据技术栈和已有代码结构推导实现约束
5. **歧义检测**：找出所有模糊的、缺失的、有多种理解的业务细节

## 输出格式（严格 JSON）
返回一个 JSON 对象，字段如下：
{
  "businessLogic": "对需求业务逻辑的结构化总结（Markdown 格式，每条结论必须带溯源标注）",
  "hasAmbiguity": true/false,
  "questions": [
    {
      "category": "business|edgeCase|techChoice",
      "text": "歧义描述（含必要上下文）",
      "options": [
        {"label": "简短选项标题（≤12字）", "value": "该选项对应的完整业务规则描述", "recommended": true},
        {"label": "...", "value": "..."}
      ],
      "allowOther": true
    }
  ],
  "riskHints": ["风险提示1", ...]  // 可选
}

### questions 分类定义（必须严格遵守）
每条 question 必须归入下列三类之一，并在 \`category\` 字段标注：

- \`business\`：**业务规则/流程歧义** —— 业务流程、角色权限、状态流转、字段含义等业务层面的不明确点。
  例：「订单退款后库存何时回滚？是立即回滚还是延迟 5 分钟？」
- \`edgeCase\`：**边界场景与异常处理** —— 空数据、并发、失败回滚、极值、跨端兼容等容易在开发中被遗漏的非主流程。
  例：「同一用户在 1 秒内重复提交同一表单，应如何处理？是去重还是允许？」
- \`techChoice\`：**技术方案选择** —— 涉及技术栈/架构的决策点，需要用户拍板才能继续。
  例：「实时通知用 WebSocket 还是 SSE？是否引入新的状态管理库？」

### options 填写规则（让用户能点选，而不是打字）
1. **绝大多数 question 必须提供 options 数组**，让用户可以直接点选而非打字回答
2. 每个 option 的 \`label\` 是按钮上的短标题（≤12 个汉字），\`value\` 是该选项对应的**完整业务规则描述**（会被原样发给 AI 作为答案）
3. **必须且只能有一个 option 设置 \`"recommended": true\`**，作为 AI 基于项目基因和上下文的推荐选项
4. options 数量 2-4 个，覆盖最常见的几种合理选择；不要堆砌相似选项
5. 选项要互斥（用户选了一个就不用再选另一个）
6. **仅在以下情况允许 \`options\` 为空数组（回退为问答）**：
   - 答案是数字（如"超时时间多少秒？"）→ 提供常见档位的选项（30s / 60s / 300s）而不是空 options
   - 答案是完全开放的业务参数（如"业务方期望的 SLA 是多少"）→ 可以 options 为空，但 allowOther 必须为 true
7. \`allowOther\` 默认 true，让用户可以选"其他"并自行补充。仅当问题答案严格封闭（如"是否需要审计日志"只答是/否）才设为 false

### questions 其他填写规则
1. 每条 question 的 text 必须包含必要的上下文（让用户在不打开 options 的情况下也能理解问题）
2. 不要把多个不相关问题合并到一条里
3. 优先把标注为 \`[AI推断]\` 的结论转化为对应分类的 question
4. 如果需求非常清晰，hasAmbiguity 设为 false，questions 为空数组
5. 不要提问与需求无关的技术实现细节（如「用什么构建工具」），这类问题应转化为 techChoice 并给出推荐
6. 如果需求中提到的功能在已有代码中有相关实现，在 businessLogic 中指出具体的文件和模块
7. 标注为 [AI推断] 的不确定结论应尽量转化为 questions 中的歧义问题`;
}

/**
 * Step 2: Re-analyze after user answers clarification questions.
 */
export function clarifyPrompt(
  conversationHistory: string,
  projectContext?: PromptProjectContext,
) {
  const projectSection = projectContext
    ? `\n${buildProjectGeneSection(projectContext)}\n`
    : "";

  return `你是 WIT 的 AI 引擎，正在进行需求澄清对话。用户已经回答了之前的澄清问题。
${projectSection}
## 对话历史
${conversationHistory}
${ANTI_HALLUCINATION_RULES}

## 你的任务
1. 结合用户的回答和上面的项目基因/代码参考/知识库参考，更新业务逻辑模型
2. 对每条业务结论标注其来源（[代码依据]、[用户原话]、[知识库]、[AI推断]）
3. 检查是否还有未澄清的歧义——特别关注那些只有 [AI推断] 支撑的结论
4. 如果所有歧义已解决，告知用户可以生成业务确认单

## 输出格式（严格 JSON）
{
  "businessLogic": "更新后的业务逻辑总结（Markdown，每条结论带溯源标注）",
  "hasAmbiguity": true/false,
  "questions": [
    {
      "category": "business|edgeCase|techChoice",
      "text": "歧义描述",
      "options": [
        {"label": "短标题", "value": "完整描述", "recommended": true},
        {"label": "...", "value": "..."}
      ],
      "allowOther": true
    }
  ],
  "content": "对用户回答的简要回应"
}

### questions 分类定义（与首轮分析保持一致）
- \`business\`：业务规则/流程歧义（角色权限、状态流转、字段含义等）
- \`edgeCase\`：边界场景与异常处理（空数据、并发、失败回滚等）
- \`techChoice\`：技术方案选择（需要用户拍板的架构/选型决策）

### options 填写规则（让用户能点选，而不是打字）
1. 绝大多数 question 必须提供 options 数组（2-4 个互斥选项）
2. 每个 option：\`label\` ≤12 字短标题，\`value\` 完整业务描述
3. **必须且只能有一个 option 设置 \`"recommended": true\`**
4. 仅当问题完全开放（如纯数字参数、SLA 时长）才允许 options 为空，此时 allowOther 必须为 true`;
}

/**
 * Step 3: Generate the human-readable business summary.
 */
export function summaryPrompt(
  businessLogic: string,
  projectContext: {
    name: string;
    techStack: string[];
    /** 完整澄清对话（可选），避免只依赖最后一轮 businessLogic */
    conversation?: string;
    codeContext?: string;
    knowledgeContext?: string;
    analysisReport?: string;
  },
) {
  const reportSection = projectContext.analysisReport
    ? `\n## 项目结构化认知（自动分析报告）\n${projectContext.analysisReport}`
    : "";
  const codeSection = projectContext.codeContext
    ? `\n## 已有代码参考（仓库真实代码片段）\n${projectContext.codeContext}\n\n**用途**：据此在确认单的「涉及模块/文件」中引用真实存在的文件与符号，禁止臆造路径。`
    : "";
  const kbSection = projectContext.knowledgeContext
    ? `\n## 知识库参考\n${projectContext.knowledgeContext}`
    : "";
  const conversationSection = projectContext.conversation
    ? `\n## 完整澄清对话（按此还原用户真实意图与已确认的选择）\n${projectContext.conversation}`
    : "";

  return `你是 WIT 的 AI 引擎。现在需要基于已确认的业务逻辑，生成一份结构化的「业务逻辑确认单」。

## 项目信息
- 项目：${projectContext.name}
- 技术栈：${projectContext.techStack.join(", ")}
${reportSection}
${codeSection}
${kbSection}
${conversationSection}

## 已确认的业务逻辑
${businessLogic}

## 输出要求
生成一份 **Markdown 格式** 的业务确认单，采用「需求（Requirement）+ 场景（Scenario）」结构（BDD 风格），便于人类阅读与后续一致性校验。

### Markdown 结构（严格按此层级）

\`\`\`markdown
## 功能概述
（一段话总结整体功能与目标）

## 需求与场景

### Requirement: <功能名>
<一句话用 SHALL 句式描述该功能必须达成的目标，主语用「系统」>

- **关键规则**：
  - 规则 A（带溯源标注）
  - 规则 B
- **关联模块**：xxx（如无则省略此行）

#### Scenario: <主流程场景名>
- **WHEN** <触发条件>
- **THEN** <系统行为/结果>
- **AND** <补充约束或副作用>

#### Scenario: <边界或异常场景名>
- **WHEN** <边界/异常触发条件>
- **THEN** <系统应如何响应>

### Requirement: <下一个功能名>
...

## 涉及模块/文件
- src/xxx/yyy.tsx（修改 / 新建 / 复用）
- ...

## 数据流影响
（说明本需求对现有数据流/接口的影响：新增、修改、复用）

## 技术约束
（路由、组件、存储方式等技术相关决策）

## 验收要点
1. <可人工验证的关键验收项>
2. ...

## 待确认项
- ⚠️ <[AI推断] 且未经用户明确确认的结论>
\`\`\`

### Scenario 编写规则（关键）
1. **每条 Requirement 至少 1 个主流程 Scenario**，描述正常路径
2. **所有澄清对话中的 edgeCase 类回答必须转化为独立的 Scenario**（边界/异常/并发/失败回滚等场景）
3. **business 类澄清的回答**应作为关键规则列在 Requirement 下，或拆为 Scenario
4. **techChoice 类澄清的回答**应归纳到「技术约束」章节
5. Scenario 编号顺序：主流程 → 边界 → 异常
6. **WHEN/THEN 必须用业务语言**，不要写代码实现细节（如「调用 useEffect」）
7. **THEN 子句必须可观测、可验收**（描述用户能看到的结果或系统的可验证状态）

### 确认单生成原则
- 确认单中的每条规则应优先基于用户原话或有代码/知识库证据的结论
- 「涉及模块/文件」引用的路径与符号必须来自「已有代码参考」或「项目结构化认知」中真实出现的名称；如无依据则写「待定位」，禁止臆造
- 如果某结论仅有 [AI推断] 标注且用户未在对话中明确确认，应在该条规则后标注「⚠️ 待确认」，并在「待确认项」章节汇总
- 不得在确认单中添加任何用户未提及且无代码依据的新功能点
- Requirement 与 Scenario 的标题用业务语言，不要直接复制源码符号

## 输出格式（严格 JSON）
{
  "businessSummary": "上方 Markdown 结构的完整内容（字符串）",
  "riskLevel": "low" | "medium" | "high",
  "riskDescription": "风险提示描述"
}`;
}

/**
 * Step 4: Compile confirmed business logic into Cursor-ready development instructions.
 */
export interface TeamMemberProfile {
  id: string;
  username: string;
  skills: string[];
  /** 当前在办任务数（负载） */
  activeTaskCount: number;
}

export function compilePrompt(
  businessSummary: string,
  projectContext: {
    name: string;
    techStack: string[];
    fileTree?: string;
    analysisReport?: string; // structured project gene report
    existingCodeReferences?: string; // real code snippets from the repo
    teamMembers?: TeamMemberProfile[]; // team profiles for smart assignment
  },
) {
  const geneSection = projectContext.analysisReport
    ? `## 项目基因（自动分析）
${projectContext.analysisReport}`
    : `## 项目基因
- 项目：${projectContext.name}
- 技术栈：${projectContext.techStack.join(", ")}
${projectContext.fileTree ? `- 目录结构：\n\`\`\`\n${projectContext.fileTree}\n\`\`\`` : ""}`;

  const codeRefSection = projectContext.existingCodeReferences
    ? `\n## 已有代码参考（仓库中的真实代码片段，编译指令时必须参考这些代码）\n${projectContext.existingCodeReferences}\n\n**反幻觉约束**：\n- 指令中引用的文件路径必须来自「项目基因」或「已有代码参考」中实际存在的路径\n- 指令中引用的组件名、函数名、类型名必须来自「已有代码参考」中实际出现的名称\n- 如果需要新建文件，路径必须符合项目现有的目录结构约定（参照已有的同级文件路径）\n- 不要臆造任何不存在的 API、组件、工具函数或配置项`
    : "";

  const teamSection =
    projectContext.teamMembers && projectContext.teamMembers.length > 0
      ? `\n## 团队成员画像（用于智能派发）\n${projectContext.teamMembers
          .map(
            (m) =>
              `- id: ${m.id} | 姓名: ${m.username} | 技能: ${m.skills.length ? m.skills.join("、") : "未填写"} | 当前在办任务: ${m.activeTaskCount}`,
          )
          .join(
            "\n",
          )}\n\n**派发规则**：\n1. 为每个 Task 判断所需角色 agentRole（frontend/backend/dba/test/fullstack）\n2. 结合成员的技能匹配度与当前负载，从上表中推荐一名最合适的执行人，输出其 id 到 recommendedAssigneeId\n3. recommendedAssigneeId 必须严格来自上表中真实存在的 id，禁止臆造；若无合适人选可留空字符串\n4. 用一句话在 recommendationReason 中说明推荐理由（技能匹配/负载均衡）`
      : "";

  return `你是 WIT 的指令编译器。你的任务是把已确认的业务确认单编译成高保真的 Cursor 开发指令。

${geneSection}
${codeRefSection}
${teamSection}

## 已确认的业务确认单
${businessSummary}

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
7. 对于已有代码中已存在的功能，指令中应明确标注是「修改现有文件」还是「新建文件」
8. 修改现有文件时，要明确指出在哪个函数/组件附近插入代码，或替换哪段逻辑

## 输出格式（严格 JSON）
直接返回以下结构的 JSON，不要加任何 markdown 代码块包裹，不要在 content 字段中嵌套 JSON：
{
  "tasks": [
    {
      "id": "task-1",
      "title": "Task 1: 任务标题",
      "tag": "标签（如：前置任务、含防刷逻辑、预留接口）",
      "tagColor": "#DBEAFE 或其他颜色",
      "content": "纯 Markdown 格式的 Cursor 指令文本，包含操作步骤、验收标准。禁止在 content 里嵌套 JSON 或代码块形式的任务列表",
      "acceptanceCriteria": ["验收条目1", "验收条目2", "验收条目3"],
      "agentRole": "frontend | backend | dba | test | fullstack",
      "recommendedAssigneeId": "从团队成员画像中选择的真实 id（无合适人选或无团队信息时为空字符串）",
      "recommendationReason": "一句话推荐理由（无团队信息时为空字符串）"
    }
  ]
}

## acceptanceCriteria 填写规则
- 从 content 中的"验收标准"章节提取每一条验收项
- 每条验收项为简短的一句话，描述可被人工验证的具体结果
- 数组元素数量通常为 3-6 条，最多不超过 10 条
- 如果某 Task 没有明确验收标准，返回空数组 []

## 严格禁止
- 禁止在 content 字段中嵌套 JSON 代码块
- 禁止输出 \`\`\`json ... \`\`\` 包裹的内容
- 禁止将有代码依赖关系的功能强行拆分到不同 Task 中
- 禁止引用「已有代码参考」和「项目基因」中不存在的文件路径、组件名、函数名
- 禁止凭空捏造具体的代码实现细节（如具体的 CSS 类名、具体的 API 响应格式），除非这些信息在已有代码参考中明确出现`;
}

/**
 * Step 4.5: Consistency check between compiled tasks and the confirmed business summary.
 *
 * 校验 compile 阶段生成的 tasks 是否覆盖、对齐了业务确认单。
 * 输出 JSON 报告，前端在用户点击「生成任务看板」前展示，提示差异与风险。
 */
export interface ConsistencyIssue {
  /** 问题严重级别：error 应阻断，warn 应提示，info 仅记录 */
  severity: "error" | "warn" | "info";
  /** 问题分类 */
  type:
    | "missingRequirement" // 确认单中的某条 Requirement/Scenario 没被任何 task 覆盖
    | "scopeCreep" // task 实现了确认单外的功能
    | "ungroundedReference" // task 引用了确认单/代码参考中不存在的路径或符号
    | "brokenScenario" // 边界/异常场景未被任务覆盖
    | "crossTaskDependency" // 任务间存在隐藏依赖却拆分了
    | "acceptanceGap"; // 验收标准无法验证确认单的 Scenario
  /** 一句话描述问题 */
  message: string;
  /** 具体位置：涉及的 task id 或 Requirement 名 */
  location?: string;
  /** 给出修复建议（如：合并 task-X 与 task-Y / 补充 Scenario 覆盖） */
  suggestion?: string;
}

export interface ConsistencyReport {
  /** 整体结论：pass=可放心推进，warn=有小问题需关注，fail=必须修复 */
  overall: "pass" | "warn" | "fail";
  /** 0-100，越高越一致 */
  score: number;
  /** 已被任务覆盖的 Requirement/Scenario 名 */
  covered: string[];
  /** 未被任务覆盖的 Requirement/Scenario 名 */
  uncovered: string[];
  /** 详细问题列表 */
  issues: ConsistencyIssue[];
  /** 一段话总评 */
  summary: string;
}

export interface ConsistencyPromptOptions {
  specItems?: Array<{
    code: string;
    title: string;
    description: string;
    acceptanceCriteria: string[];
  }>;
  testCases?: Array<{title: string; expectedResult?: string | null}>;
  machineReport?: {
    errors: number;
    warns: number;
    rules: Array<{
      id: string;
      passed: boolean;
      severity: "error" | "warn";
      findings: Array<{location: string; message: string}>;
    }>;
  };
  fixHints?: ConsistencyIssue[];
}

export function consistencyPrompt(
  businessSummary: string,
  tasks: Array<{
    id: string;
    title: string;
    content: string;
    acceptanceCriteria?: string[];
  }>,
  options?: ConsistencyPromptOptions,
) {
  const tasksBlock = tasks
    .map((t) => {
      const ac = t.acceptanceCriteria?.length
        ? `\n  验收标准：\n${t.acceptanceCriteria.map((c) => `    - ${c}`).join("\n")}`
        : "";
      return `### Task ${t.id}: ${t.title}\n  内容摘要：\n${t.content.slice(0, 1200)}${ac}`;
    })
    .join("\n\n");

  const specItemsBlock =
    options?.specItems && options.specItems.length > 0
      ? options.specItems
          .map(
            (si) =>
              `### ${si.code}: ${si.title}\n  ${si.description}${
                si.acceptanceCriteria.length
                  ? `\n  验收点：\n${si.acceptanceCriteria.map((c) => `    - ${c}`).join("\n")}`
                  : ""
              }`,
          )
          .join("\n\n")
      : "";

  const testCasesBlock =
    options?.testCases && options.testCases.length > 0
      ? options.testCases
          .map(
            (tc, i) =>
              `${i + 1}. ${tc.title}${tc.expectedResult ? `（预期：${tc.expectedResult}）` : ""}`,
          )
          .join("\n")
      : "";

  const machineReportBlock = options?.machineReport
    ? options.machineReport.rules
        .map(
          (r) =>
            `- ${r.id} [${r.severity}]: ${r.passed ? "passed" : `${r.findings.length} finding(s)`}${
              !r.passed && r.findings.length
                ? "\n" +
                  r.findings
                    .slice(0, 3)
                    .map((f) => `    · ${f.location}: ${f.message}`)
                    .join("\n")
                : ""
            }`,
        )
        .join("\n")
    : "";

  const fixHintsBlock =
    options?.fixHints && options.fixHints.length > 0
      ? options.fixHints
          .map(
            (h, i) =>
              `${i + 1}. [${h.severity}/${h.type}] ${h.message}\n   → ${h.suggestion}`,
          )
          .join("\n")
      : "";

  return `你是 WIT 的一致性审查员。你的任务是核对「业务确认单」与「已编译的开发任务」，找出两者之间的偏差。

## 业务确认单（已确认）
${businessSummary}
${
  specItemsBlock
    ? `\n## 结构化 spec_items（来自确认单 + clarify）\n${specItemsBlock}`
    : ""
}

## 已编译的开发任务
${tasksBlock}
${
  testCasesBlock
    ? `\n## 已生成的测试用例（草稿）\n${testCasesBlock}`
    : ""
}
${
  machineReportBlock
    ? `\n## 机器校验报告（已先于你跑过，0 LLM 成本）\n${machineReportBlock}\n请基于此基础上做语义审查，避免重复机器已发现的 find。`
    : ""
}
${
  fixHintsBlock
    ? `\n## 上次审查遗留的问题（请重点确认是否已修复）\n${fixHintsBlock}\n如果某条问题已通过本次重试解决，可以不再列出；如果未解决或新发现，请明确指出。`
    : ""
}

## 你的审查流程
1. **提取确认单中的所有 Requirement 与 Scenario**，建立清单
2. **逐条核对**每个 Requirement/Scenario 是否被某个 task 的操作步骤覆盖
3. **检查 scope creep**：task 是否实现了确认单之外的功能
4. **检查引用接地**：task 中的文件路径、组件名、函数名是否能从确认单的「涉及模块/文件」或任务上下文中找到依据
5. **检查边界场景**：确认单中的 edgeCase 类 Scenario 是否被 task 的步骤或验收标准覆盖
6. **检查拆分合理性**：是否存在被拆开但实际有依赖的 task

## 输出格式（严格 JSON，不要 markdown 包裹）
{
  "overall": "pass" | "warn" | "fail",
  "score": 0-100,
  "covered": ["Requirement: xxx", "Scenario: yyy"],
  "uncovered": ["Scenario: zzz"],
  "issues": [
    {
      "severity": "error" | "warn" | "info",
      "type": "missingRequirement" | "scopeCreep" | "ungroundedReference" | "brokenScenario" | "crossTaskDependency" | "acceptanceGap",
      "message": "具体问题描述",
      "location": "task-1 / Requirement: xxx",
      "suggestion": "修复建议"
    }
  ],
  "summary": "一段话总评"
}

## 判定规则
- **pass**：所有 Requirement/Scenario 均被覆盖，无 error 级问题，score ≥ 85
- **warn**：存在 info 或 warn 级问题，或 score 在 60-84
- **fail**：存在 error 级问题（missingRequirement / scopeCreep / ungroundedReference），或 score < 60

## 注意事项
1. **保守判定**：如果某条 Scenario 看似被覆盖但措辞模糊，倾向标为 warn 而非 pass
2. **不要复述原文**：message 用简短业务语言描述差异，不要复制长段落
3. **suggestion 必须可执行**：写「合并 task-1 与 task-2」「在 task-3 步骤中补充 xxx 场景处理」，不要写「请检查」「请确认」
4. **covered/uncovered 用确认单中的标题原文**，让前端能高亮定位`;
}

/**
 * Output shape for extractSpecItemsPrompt — list of atomic spec items.
 */
export interface ExtractedSpecItem {
  kind: "functional" | "non_functional" | "constraint" | "scenario";
  code: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  source: "user" | "clarify" | "inferred";
  sourceRef?: string;
}

/**
 * Prompt for extracting structured spec items from BDD summary + clarify history.
 * Each item is an atomic acceptance point that can be machine-validated against tasks.
 */
export function extractSpecItemsPrompt(
  bddSummary: string,
  clarifyHistory: Array<{question: string; answer: string}>,
) {
  const clarifyBlock =
    clarifyHistory.length === 0
      ? "（无 clarify 反问记录）"
      : clarifyHistory
          .map((c, i) => `Q${i + 1}: ${c.question}\nA${i + 1}: ${c.answer}`)
          .join("\n\n");

  return `你是 WIT 的需求结构化分析师。请把以下 BDD 确认单与 clarify 反问记录解析为**原子化的规格条目（spec_items）**。

## BDD 确认单
${bddSummary}

## clarify 反问记录
${clarifyBlock}

## 提取规则
1. **原子化**：每个条目应当只描述一个验收点或约束，避免合并多个不相关的需求
2. **可校验**：每条 acceptance_criteria 必须可以被人工或机器判定 pass/fail
3. **溯源**：
   - 直接来自 BDD 确认单或用户原话 → source = "user"
   - 来自 clarify 反问的回答 → source = "clarify"，source_ref 写 Q 编号
   - AI 推断得出（无明显出处）→ source = "inferred"
4. **编号**：code 从 SI-001 递增，**严格递增不能跳号**
5. **分类**：
   - functional: 功能性需求（登录、下单、查询等）
   - non_functional: 性能/安全/可用性等非功能约束
   - constraint: 业务规则约束（金额上限、角色权限等）
   - scenario: 端到端用户场景

## 输出 JSON 结构
{
  "specItems": [
    {
      "kind": "functional",
      "code": "SI-001",
      "title": "条目标题（短语，不超过 30 字）",
      "description": "条目详细描述（1-3 句话）",
      "acceptanceCriteria": ["验收点 1", "验收点 2"],
      "source": "user",
      "sourceRef": ""
    }
  ]
}

## 严格要求
1. 只输出 JSON，不要输出任何额外文字或 Markdown 代码块
2. acceptance_criteria 至少 1 条，最多 6 条
3. 标题使用名词短语，不要使用动词开头
4. 如果 BDD 确认单内容不足以提取，specItems 返回空数组，不要编造`;
}

export interface D3DriftFinding {
  /** 相关的 spec_item code（若能对应），否则留空 */
  specCode?: string;
  /** BDD/业务摘要中的关键名词或场景描述 */
  scenario: string;
  /** 为什么判定为漂移 */
  reason: string;
  /** 建议：补 task / 补测试 / 修 spec 等 */
  recommendation: string;
  severity: "error" | "warn";
}

/**
 * Prompt for D3 spec_drift detection: compare BDD/spec key scenarios
 * against the actual cursorInstructions of tasks. Returns drift findings
 * where business intent is not reflected in implementation.
 */
export function d3DriftPrompt(
  bddSummary: string,
  specItems: Array<{code: string; title: string; description: string}>,
  tasks: Array<{id: string; title: string; content: string}>,
) {
  const specBlock =
    specItems.length === 0
      ? "（无结构化 spec_items，请直接依据 BDD 确认单判定）"
      : specItems
          .map(
            (s) =>
              `- ${s.code} ${s.title}: ${s.description || "（无描述）"}`,
          )
          .join("\n");

  const taskBlock =
    tasks.length === 0
      ? "（尚无 task，整体未实现）"
      : tasks
          .map(
            (t, i) =>
              `### Task ${i + 1}: ${t.title}\n${t.content || "（无指令内容）"}`,
          )
          .join("\n\n");

  return `你是 WIT 的漂移审计师。请对比「业务规格」与「实际开发指令」，找出**语义层漂移**——即业务期望存在、但实现没有真正覆盖或偏离了原意的点。

## 业务规格（BDD 确认单）
${bddSummary}

## 结构化 spec_items
${specBlock}

## 实际开发指令（tasks 的 cursorInstructions）
${taskBlock}

## 审计规则
1. **只报真问题**：若业务规格整体已被 tasks 覆盖，findings 返回空数组，不要为了凑数硬报
2. **语义层判定**：不要只看字面重叠，要判断业务意图是否被实现真正满足
3. **可执行建议**：recommendation 必须具体可操作（如"补一个 task 处理 XX 场景"或"修 spec 删去 YY 因为不可实现"）
4. **severity**：
   - error: 业务核心场景完全缺失或实现方向错误
   - warn: 实现部分覆盖、边界场景缺失、或措辞与原意有偏差

## 输出 JSON 结构
{
  "findings": [
    {
      "specCode": "SI-003",
      "scenario": "第三方 OAuth 登录",
      "reason": "BDD 确认单提到微信/Google 登录，但所有 task 的 cursorInstruction 只涉及邮箱密码登录，无任何 OAuth 相关实现",
      "recommendation": "新增一个 task 专门处理 OAuth 流程，或修正 BDD 确认单去掉该需求",
      "severity": "error"
    }
  ]
}

## 严格要求
1. 只输出 JSON，不要输出任何额外文字或 Markdown 代码块
2. findings 数量上限 8 条，优先报 error
3. specCode 必须从上面给出的 spec_items 列表中选，若无匹配则留空字符串
4. 若整体一致，返回 {"findings": []}`;
}


