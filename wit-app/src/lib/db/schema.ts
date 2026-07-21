import {
  pgTable,
  uuid,
  text,
  timestamp,
  date,
  jsonb,
  pgEnum,
  integer,
  real,
  boolean,
  index,
  uniqueIndex,
  customType,
} from "drizzle-orm/pg-core";
import {relations, sql} from "drizzle-orm";

// pgvector custom type for embedding columns
const vector = customType<{data: number[]; driverData: string}>({
  dataType(config) {
    const dimension = (config as {dimension?: number})?.dimension ?? 1024;
    return `vector(${dimension})`;
  },
  fromDriver(value: string): number[] {
    return value
      .slice(1, -1)
      .split(",")
      .map(Number);
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
});

// ── Enums ──────────────────────────────────────────────
export const requirementStatusEnum = pgEnum("requirement_status", [
  "draft",
  "analyzing",
  "clarifying",
  "confirmed",
  "compiled",
]);

export const requirementPriorityEnum = pgEnum("requirement_priority", [
  "p0",
  "p1",
  "p2",
  "p3",
]);

export const userStatusEnum = pgEnum("user_status", [
  "active",
  "pending",
  "disabled",
]);

export const conversationRoleEnum = pgEnum("conversation_role", [
  "system",
  "assistant",
  "user",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "pending",
  "in_progress",
  "ai_completed",
  "to_test",
  "testing",
  "completed",
]);

// ── Tables ─────────────────────────────────────────────

export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  isSystem: boolean("is_system").default(false).notNull(),
  permissions: jsonb("permissions").default({}).notNull(),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  username: text("username").notNull(),
  passwordHash: text("password_hash").notNull(),
  roleId: uuid("role_id")
    .notNull()
    .references(() => roles.id),
  status: userStatusEnum("status").default("pending").notNull(),
  // 技能标签，供 AI 智能派发时作为成员画像上下文
  skills: jsonb("skills").$type<string[]>().default([]).notNull(),
  // 消息通知偏好（如 wecom_app），以及对应渠道的目标 ID（如企业微信 UserId）
  notifyProvider: text("notify_provider"),
  notifyTargetId: text("notify_target_id"),
  // 个人访问令牌（PAT）的 SHA-256 哈希，供本地 Scheduler 鉴权拉取；不存明文
  patTokenHash: text("pat_token_hash"),
  lastActiveAt: timestamp("last_active_at", {withTimezone: true}),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  techStack: jsonb("tech_stack").$type<string[]>().default([]),
  fileTree: text("file_tree"),
  fileTreeParsed: jsonb("file_tree_parsed"),
  // Repo credentials (token encrypted with AES-256-GCM via REPO_CREDENTIAL_SECRET)
  repoUrl: text("repo_url"),
  repoBranch: text("repo_branch"),
  repoUsername: text("repo_username"),
  repoTokenEncrypted: text("repo_token_encrypted"),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

export const userProjects = pgTable("user_projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, {onDelete: "cascade"}),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, {onDelete: "cascade"}),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

export const requirements = pgTable("requirements", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, {onDelete: "cascade"}),
  title: text("title").notNull(),
  rawText: text("raw_text"),
  status: requirementStatusEnum("status").default("draft").notNull(),
  // 业务编号（如 REQ-2026-001），由 API 层生成，全局唯一
  reqNo: text("req_no").unique(),
  priority: requirementPriorityEnum("priority").default("p2").notNull(),
  // PM 维度：归属部门、业务对接人、经办负责人
  department: text("department"),
  contact: text("contact"),
  ownerId: uuid("owner_id").references(() => users.id, {
    onDelete: "set null",
  }),
  // 核定工时（小时）与计划排期
  approvedHours: integer("approved_hours"),
  testDate: timestamp("test_date", {withTimezone: true}),
  releaseDate: timestamp("release_date", {withTimezone: true}),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  // 脚本化数据导入用：metadata.seed = 'import-script-v1' 等
  metadata: jsonb("metadata").default({}).notNull(),
});

// 需求变更历史：记录 PM 元数据/状态等字段的每次修改，供审计追溯
export const requirementHistory = pgTable(
  "requirement_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requirementId: uuid("requirement_id")
      .notNull()
      .references(() => requirements.id, {onDelete: "cascade"}),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // 动作类型：created | updated
    action: text("action").notNull(),
    // 字段级变更明细：{ field: { from, to } }
    changes: jsonb("changes"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("requirement_history_requirement_id_idx").on(table.requirementId),
  ],
);

export const requirementAttachments = pgTable("requirement_attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  requirementId: uuid("requirement_id")
    .notNull()
    .references(() => requirements.id, {onDelete: "cascade"}),
  fileName: text("file_name"),
  filePath: text("file_path").notNull(),
  fileType: text("file_type").notNull(),
  visionAnalysis: jsonb("vision_analysis"),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  requirementId: uuid("requirement_id")
    .notNull()
    .references(() => requirements.id, {onDelete: "cascade"}),
  role: conversationRoleEnum("role").notNull(),
  content: text("content").notNull(),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

export const outputs = pgTable("outputs", {
  id: uuid("id").primaryKey().defaultRandom(),
  requirementId: uuid("requirement_id")
    .notNull()
    .references(() => requirements.id, {onDelete: "cascade"}),
  businessSummary: text("business_summary"),
  cursorInstructions: text("cursor_instructions"),
  riskHint: text("risk_hint"),
  confirmedAt: timestamp("confirmed_at", {withTimezone: true}),
  latestConsistencyRunId: uuid("latest_consistency_run_id"),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  metadata: jsonb("metadata").default({}).notNull(),
});

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  outputId: uuid("output_id")
    .notNull()
    .references(() => outputs.id, {onDelete: "cascade"}),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, {onDelete: "cascade"}),
  title: text("title").notNull(),
  cursorInstruction: text("cursor_instruction"),
  acceptanceCriteria: jsonb("acceptance_criteria")
    .$type<{text: string; done: boolean}[]>()
    .default([]),
  status: taskStatusEnum("status").default("pending").notNull(),
  // 所需角色（frontend/backend/dba/test/fullstack），供本地 Scheduler 选择特化 Agent
  agentRole: text("agent_role"),
  // 最终执行人（一键下发后确定），本地 Scheduler 仅拉取 assigneeId 匹配自己的任务
  assigneeId: uuid("assignee_id").references(() => users.id, {
    onDelete: "set null",
  }),
  // AI 推荐执行人及推荐理由（Human-in-the-Loop：PM 可在下发前微调）
  recommendedAssigneeId: uuid("recommended_assignee_id").references(
    () => users.id,
    {onDelete: "set null"},
  ),
  recommendationReason: text("recommendation_reason"),
  // AI 依据验收标准生成的测试用例
  testCases: jsonb("test_cases")
    .$type<
      {title: string; steps: string; expected: string; done?: boolean}[]
    >()
    .default([]),
  branchName: text("branch_name"),
  // spec-kit：task 直接挂 spec_item 的 id 列表（spec_links 是另一条路径）
  specItemIds: uuid("spec_item_ids").array().default([]).notNull(),
  orderIndex: integer("order_index").default(0).notNull(),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  metadata: jsonb("metadata").default({}).notNull(),
});

// 项目仓库分析缓存
export const projectAnalyses = pgTable("project_analyses", {
  id: uuid("id").defaultRandom().primaryKey(),
  projectId: uuid("project_id").references(() => projects.id, {
    onDelete: "cascade",
  }),
  repoUrl: text("repo_url").notNull(),
  commitSha: text("commit_sha").notNull(),
  repoDir: text("repo_dir"),
  report: jsonb("report"),
  status: text("status").default("pending").notNull(), // pending | analyzing | done | error
  errorMessage: text("error_message"),
  isForced: boolean("is_forced").default(false),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

// ── 通用聊天会话（P0）────────────────────────────────────
// 解耦 requirementId 的独立会话实体；project / requirement 均可空。
// 与 conversations 表并行（后者仅供需求 clarify 流程，不做数据迁移）。

export const chatSessionVisibilityEnum = pgEnum("chat_session_visibility", [
  "private",
  "shared",
]);

export const chatMessageRoleEnum = pgEnum("chat_message_role", [
  "user",
  "assistant",
  "tool",
  "system",
]);

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, {onDelete: "cascade"}),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "cascade",
    }),
    requirementId: uuid("requirement_id").references(() => requirements.id, {
      onDelete: "cascade",
    }),
    // P2 起作为外键关联 agents 表，迁移期间不约束
    agentId: uuid("agent_id"),
    visibility: chatSessionVisibilityEnum("visibility").default("private").notNull(),
    // P1+ 约定：{ skillIds: string[], contextMode: 'auto' | 'none' }
    metadata: jsonb("metadata").default({}).notNull(),
    lastMessageAt: timestamp("last_message_at", {withTimezone: true}),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("chat_sessions_user_id_idx").on(table.userId),
    index("chat_sessions_project_id_idx").on(table.projectId),
    index("chat_sessions_last_message_at_idx").on(table.lastMessageAt),
  ],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => chatSessions.id, {onDelete: "cascade"}),
    role: chatMessageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    // assistant tool_calls: OpenAI tool_call 数组（含 id / name / arguments）
    toolCalls: jsonb("tool_calls"),
    // P0 暂时内联，P3 考虑独立 attachments 表
    attachments: jsonb("attachments"),
    tokensIn: integer("tokens_in").default(0).notNull(),
    tokensOut: integer("tokens_out").default(0).notNull(),
    error: text("error"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [index("chat_messages_session_created_idx").on(table.sessionId, table.createdAt)],
);

// ── Skill 框架（P1）────────────────────────────────────
// 三种 kind：
//   - builtin  : 代码内置的 BaseSkill 子类，DB 行只承载启用状态 + 描述
//   - prompt   : 仅存 prompt_template，由 LLM 决定是否调用
//   - remote   : MCP 桥接（P4），mcp_id + tool_name 定位 MCP tool
// chat_sessions.metadata.skillIds 引用这里的 id。

export const skillKindEnum = pgEnum("skill_kind", ["builtin", "prompt", "remote"]);

export const skills = pgTable(
  "skills",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").unique().notNull(),
    kind: skillKindEnum("kind").default("builtin").notNull(),
    description: text("description"),
    parametersSchema: jsonb("parameters_schema").default({}).notNull(),
    promptTemplate: text("prompt_template"),
    config: jsonb("config").default({}).notNull(),
    isEnabled: boolean("is_enabled").default(true).notNull(),
    creatorId: uuid("creator_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // P4 起 MCP 桥接填这两个字段
    mcpId: uuid("mcp_id"),
    toolName: text("tool_name"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("skills_kind_idx").on(table.kind),
    index("skills_enabled_idx").on(table.isEnabled),
  ],
);

// ── Agents (P2) ───────────────────────────────────────
// chat_sessions.agent_id 软挂载到这里。seed 3 个内置 agent（通用助手 / 源码问答 / 业务分析师）。

export const agentKindEnum = pgEnum("agent_kind", ["builtin", "custom"]);

export const agents = pgTable(
  "agents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    description: text("description"),
    kind: agentKindEnum("kind").default("custom").notNull(),
    systemPrompt: text("system_prompt").default("").notNull(),
    modelProvider: text("model_provider").default("deepseek").notNull(),
    modelName: text("model_name"),
    temperature: real("temperature").default(0.5),
    skillIds: jsonb("skill_ids").default([]).notNull(),
    maxToolRounds: integer("max_tool_rounds").default(8),
    isBuiltin: boolean("is_builtin").default(false).notNull(),
    creatorId: uuid("creator_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("agents_creator_idx").on(table.creatorId),
    index("agents_builtin_idx").on(table.isBuiltin),
  ],
);

// ── Knowledge Base ────────────────────────────────────

// ── Prototypes (P3) ───────────────────────────────────
// AI 生成的单文件原型，通过 /preview/[id]?token=... 公开渲染（iframe sandbox="allow-scripts"）。

export const prototypeFrameworkEnum = pgEnum("prototype_framework", [
  "html",
  "react-standalone",
]);

export const prototypeStatusEnum = pgEnum("prototype_status", [
  "pending",
  "generating",
  "ready",
  "error",
]);

export const prototypes = pgTable(
  "prototypes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").references(() => chatSessions.id, {
      onDelete: "cascade",
    }),
    requirementId: uuid("requirement_id").references(() => requirements.id, {
      onDelete: "set null",
    }),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    title: text("title").default("未命名原型").notNull(),
    description: text("description"),
    framework: prototypeFrameworkEnum("framework").default("html").notNull(),
    source: text("source").default("").notNull(),
    previewToken: text("preview_token").notNull(),
    status: prototypeStatusEnum("status").default("pending").notNull(),
    error: text("error"),
    version: integer("version").default(1).notNull(),
    creatorId: uuid("creator_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("prototypes_session_idx").on(table.sessionId),
    index("prototypes_project_idx").on(table.projectId),
    index("prototypes_creator_idx").on(table.creatorId),
    uniqueIndex("prototypes_preview_token_uniq").on(table.previewToken),
  ],
);

export const prototypeVersionChangeTypeEnum = pgEnum(
  "prototype_version_change_type",
  ["initial", "revise", "manual", "rollback"],
);

export const prototypeVersions = pgTable(
  "prototype_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    prototypeId: uuid("prototype_id")
      .references(() => prototypes.id, {onDelete: "cascade"})
      .notNull(),
    source: text("source").default("").notNull(),
    version: integer("version").notNull(),
    instruction: text("instruction"),
    selectedElement: jsonb("selected_element"),
    changeType: prototypeVersionChangeTypeEnum("change_type")
      .default("revise")
      .notNull(),
    createdBy: uuid("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("prototype_versions_proto_idx").on(table.prototypeId),
    index("prototype_versions_proto_ver_idx").on(table.prototypeId, table.version),
  ],
);

// 需求 ↔ 原型 多对多关联（P6）
// 一条需求可挂多个原型作为视觉/交互参考；一个原型也可被多条需求复用。
// 不塞 prompt：scheduler 拉任务时把 prototypeIds 下发，本地 agent 自己 fetch source 文件。
export const requirementPrototypes = pgTable(
  "requirement_prototypes",
  {
    requirementId: uuid("requirement_id")
      .notNull()
      .references(() => requirements.id, {onDelete: "cascade"}),
    prototypeId: uuid("prototype_id")
      .notNull()
      .references(() => prototypes.id, {onDelete: "cascade"}),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("requirement_prototypes_req_proto_uq").on(
      table.requirementId,
      table.prototypeId,
    ),
    index("requirement_prototypes_proto_idx").on(table.prototypeId),
  ],
);

export const knowledgeSourceTypeEnum = pgEnum("knowledge_source_type", [
  "code_pattern",
  "business_rule",
  "api_doc",
  "decision",
  "requirement_doc",
  "prototype",
  "design_spec",
  "manual",
]);

export const embeddingStatusEnum = pgEnum("embedding_status", [
  "pending",
  "done",
  "error",
]);

export const knowledgeEntries = pgTable("knowledge_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, {onDelete: "cascade"}),
  title: text("title").notNull(),
  content: text("content").notNull(),
  sourceType: knowledgeSourceTypeEnum("source_type").notNull(),
  sourceRef: text("source_ref"),
  metadata: jsonb("metadata").default({}),
  embeddingStatus: embeddingStatusEnum("embedding_status")
    .default("pending")
    .notNull(),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

export const knowledgeEmbeddings = pgTable(
  "knowledge_embeddings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => knowledgeEntries.id, {onDelete: "cascade"}),
    chunkIndex: integer("chunk_index").default(0).notNull(),
    chunkText: text("chunk_text").notNull(),
    embedding: vector("embedding", {dimension: 1024} as never),
    modelVersion: text("model_version").default("text-embedding-v3").notNull(),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("ke_entry_id_idx").on(table.entryId),
  ],
);

// 源码级语义索引：按符号（函数/类/方法等）切块并向量化，
// 供「代码问答」与「需求分析」做语义检索，替代纯 grep。
export const codeChunks = pgTable(
  "code_chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {onDelete: "cascade"}),
    // 关联到某次仓库分析（对应一个 commitSha），换 commit 时整体重建
    analysisId: uuid("analysis_id").references(() => projectAnalyses.id, {
      onDelete: "cascade",
    }),
    filePath: text("file_path").notNull(),
    language: text("language"),
    // 符号名与类型：function | class | method | interface | type | block
    symbolName: text("symbol_name"),
    symbolKind: text("symbol_kind"),
    startLine: integer("start_line").default(0).notNull(),
    endLine: integer("end_line").default(0).notNull(),
    chunkText: text("chunk_text").notNull(),
    embedding: vector("embedding", {dimension: 1024} as never),
    modelVersion: text("model_version").default("text-embedding-v3").notNull(),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("code_chunks_project_id_idx").on(table.projectId),
    index("code_chunks_analysis_id_idx").on(table.analysisId),
  ],
);

// ── Scheduler ─────────────────────────────────────────

export const schedulerJobStatusEnum = pgEnum("scheduler_job_status", [
  "pending",
  "planning",
  "executing",
  "verifying",
  "reviewing",
  "done",
  "failed",
]);

export const schedulerJobs = pgTable("scheduler_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id")
    .notNull()
    .references(() => tasks.id, {onDelete: "cascade"}),
  status: schedulerJobStatusEnum("status").default("pending").notNull(),
  branchName: text("branch_name"),
  executionPlan: jsonb("execution_plan"),
  reviewReport: text("review_report"),
  reviewGrade: text("review_grade"),
  resultSummary: text("result_summary"),
  errorMessage: text("error_message"),
  // 每轮验证/评审记录，供 Web 端「实时工作流」可视化
  iterations: jsonb("iterations").default([]),
  attemptCount: integer("attempt_count").default(0).notNull(),
  pushedAt: timestamp("pushed_at", {withTimezone: true}),
  startedAt: timestamp("started_at", {withTimezone: true}),
  finishedAt: timestamp("finished_at", {withTimezone: true}),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

// ── Notifications ─────────────────────────────────────

// 站内通知：与企业微信推送并存，任务完成/失败等事件写入，供顶部铃铛展示。
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, {onDelete: "cascade"}),
    // 事件类型：task_done | task_failed | 其他
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    // 点击后跳转的应用内链接（如 /tasks/<id>）
    link: text("link"),
    readAt: timestamp("read_at", {withTimezone: true}),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [index("notifications_user_id_idx").on(table.userId)],
);

// ── Test Management ───────────────────────────────────

// 测试用例类型 / 优先级 / 状态
export const testCaseTypeEnum = pgEnum("test_case_type", [
  "functional",
  "api",
  "ui",
  "integration",
  "e2e",
  "performance",
  "security",
]);

export const testCasePriorityEnum = pgEnum("test_case_priority", [
  "p0",
  "p1",
  "p2",
  "p3",
]);

export const testCaseStatusEnum = pgEnum("test_case_status", [
  "draft",
  "active",
  "deprecated",
]);

// 执行批次类型 / 状态
export const testRunTypeEnum = pgEnum("test_run_type", [
  "manual",
  "automated",
]);

export const testRunStatusEnum = pgEnum("test_run_status", [
  "pending",
  "running",
  "passed",
  "failed",
  "aborted",
]);

// 批次内单条用例的执行结果
export const testRunCaseStatusEnum = pgEnum("test_run_case_status", [
  "pending",
  "running",
  "passed",
  "failed",
  "blocked",
  "skipped",
]);

// 缺陷严重程度 / 优先级 / 状态
export const defectSeverityEnum = pgEnum("defect_severity", [
  "critical",
  "major",
  "minor",
  "trivial",
]);

export const defectPriorityEnum = pgEnum("defect_priority", [
  "p0",
  "p1",
  "p2",
  "p3",
]);

export const defectStatusEnum = pgEnum("defect_status", [
  "open",
  "in_progress",
  "resolved",
  "closed",
  "reopened",
  "rejected",
]);

// 测试用例：项目下可复用的测试资产，可选关联到需求或任务
export const testCases = pgTable(
  "test_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {onDelete: "cascade"}),
    requirementId: uuid("requirement_id").references(() => requirements.id, {
      onDelete: "set null",
    }),
    taskId: uuid("task_id").references(() => tasks.id, {
      onDelete: "set null",
    }),
    // 业务编号（如 TC-1001），由 API 层生成，全局唯一
    caseNo: text("case_no").notNull().unique(),
    title: text("title").notNull(),
    type: testCaseTypeEnum("type").default("functional").notNull(),
    priority: testCasePriorityEnum("priority").default("p2").notNull(),
    preconditions: text("preconditions"),
    // 测试步骤：[{ action, expected? }]
    steps: jsonb("steps")
      .$type<{action: string; expected?: string}[]>()
      .default([])
      .notNull(),
    expectedResult: text("expected_result"),
    status: testCaseStatusEnum("status").default("draft").notNull(),
    // spec-kit：区分 AI 草稿 / 人工创建 / 导入；last_run_status 缓存最近执行结果
    source: text("source").default("human"),
    lastRunStatus: text("last_run_status"),
    creatorId: uuid("creator_id").references(() => users.id, {
      onDelete: "set null",
    }),
    assigneeId: uuid("assignee_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("test_cases_project_id_idx").on(table.projectId),
    index("test_cases_requirement_id_idx").on(table.requirementId),
    index("test_cases_task_id_idx").on(table.taskId),
  ],
);

// 执行批次：一次手动/自动化测试执行，聚合若干用例并汇总结果
export const testRuns = pgTable(
  "test_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {onDelete: "cascade"}),
    // 被测版本/构建标识（可选）
    version: text("version"),
    name: text("name").notNull(),
    type: testRunTypeEnum("type").default("manual").notNull(),
    status: testRunStatusEnum("status").default("pending").notNull(),
    triggeredById: uuid("triggered_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    startedAt: timestamp("started_at", {withTimezone: true}),
    finishedAt: timestamp("finished_at", {withTimezone: true}),
    // 汇总计数
    totalCount: integer("total_count").default(0).notNull(),
    passedCount: integer("passed_count").default(0).notNull(),
    failedCount: integer("failed_count").default(0).notNull(),
    blockedCount: integer("blocked_count").default(0).notNull(),
    skippedCount: integer("skipped_count").default(0).notNull(),
    // 日志/结果摘要（自动化可写完整日志，手动可写备注）
    summary: text("summary"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [index("test_runs_project_id_idx").on(table.projectId)],
);

// 批次-用例关联：记录某批次中每条用例的执行结果
export const testRunCases = pgTable(
  "test_run_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => testRuns.id, {onDelete: "cascade"}),
    caseId: uuid("case_id")
      .notNull()
      .references(() => testCases.id, {onDelete: "cascade"}),
    status: testRunCaseStatusEnum("status").default("pending").notNull(),
    actualResult: text("actual_result"),
    executorId: uuid("executor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    executedAt: timestamp("executed_at", {withTimezone: true}),
    // 执行耗时（毫秒）
    durationMs: integer("duration_ms"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("test_run_cases_run_case_uq").on(table.runId, table.caseId),
    index("test_run_cases_run_id_idx").on(table.runId),
    index("test_run_cases_case_id_idx").on(table.caseId),
  ],
);

// 缺陷：可关联需求/任务/测试用例/执行批次，独立于测试用例存在
export const defects = pgTable(
  "defects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {onDelete: "cascade"}),
    requirementId: uuid("requirement_id").references(() => requirements.id, {
      onDelete: "set null",
    }),
    taskId: uuid("task_id").references(() => tasks.id, {
      onDelete: "set null",
    }),
    testCaseId: uuid("test_case_id").references(() => testCases.id, {
      onDelete: "set null",
    }),
    testRunId: uuid("test_run_id").references(() => testRuns.id, {
      onDelete: "set null",
    }),
    // 业务编号（如 BUG-1001），由 API 层生成，全局唯一
    defectNo: text("defect_no").notNull().unique(),
    title: text("title").notNull(),
    description: text("description"),
    severity: defectSeverityEnum("severity").default("major").notNull(),
    priority: defectPriorityEnum("priority").default("p2").notNull(),
    status: defectStatusEnum("status").default("open").notNull(),
    reporterId: uuid("reporter_id").references(() => users.id, {
      onDelete: "set null",
    }),
    assigneeId: uuid("assignee_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolution: text("resolution"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    closedAt: timestamp("closed_at", {withTimezone: true}),
  },
  (table) => [
    index("defects_project_id_idx").on(table.projectId),
    index("defects_status_idx").on(table.status),
    index("defects_test_case_id_idx").on(table.testCaseId),
    index("defects_test_run_id_idx").on(table.testRunId),
  ],
);

// 缺陷状态历史：记录每次状态流转，供追溯与看板统计
export const defectHistory = pgTable(
  "defect_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    defectId: uuid("defect_id")
      .notNull()
      .references(() => defects.id, {onDelete: "cascade"}),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    // 创建时 fromStatus 可空
    fromStatus: defectStatusEnum("from_status"),
    toStatus: defectStatusEnum("to_status").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [index("defect_history_defect_id_idx").on(table.defectId)],
);

// ── Version Management ────────────────────────────────

// 版本状态：待审批 / 审批中 / 已发版 / 已回滚
export const versionStatusEnum = pgEnum("version_status", [
  "pending",
  "reviewing",
  "released",
  "rolled_back",
]);

// 审批节点状态：待处理 / 通过 / 驳回
export const approvalStatusEnum = pgEnum("approval_status", [
  "pending",
  "approved",
  "rejected",
]);

// 版本/发版计划：聚合若干需求，串联审批与发布流程
export const versions = pgTable(
  "versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {onDelete: "cascade"}),
    version: text("version").notNull(),
    status: versionStatusEnum("status").default("pending").notNull(),
    ownerId: uuid("owner_id").references(() => users.id, {
      onDelete: "set null",
    }),
    plannedAt: timestamp("planned_at", {withTimezone: true}),
    releasedAt: timestamp("released_at", {withTimezone: true}),
    releaseNotes: text("release_notes"),
    rollbackNote: text("rollback_note"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [index("versions_project_id_idx").on(table.projectId)],
);

// 版本-需求关联：一个版本可包含多个需求（多对多）
export const versionRequirements = pgTable(
  "version_requirements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => versions.id, {onDelete: "cascade"}),
    requirementId: uuid("requirement_id")
      .notNull()
      .references(() => requirements.id, {onDelete: "cascade"}),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex("version_requirements_version_req_uq").on(
      table.versionId,
      table.requirementId,
    ),
    index("version_requirements_version_id_idx").on(table.versionId),
    index("version_requirements_requirement_id_idx").on(table.requirementId),
  ],
);

// 版本审批：记录每个审批节点的审批人、状态与意见
export const versionApprovals = pgTable(
  "version_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => versions.id, {onDelete: "cascade"}),
    reviewerId: uuid("reviewer_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: approvalStatusEnum("status").default("pending").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [index("version_approvals_version_id_idx").on(table.versionId)],
);

// ── Relations ──────────────────────────────────────────

export const usersRelations = relations(users, ({one, many}) => ({
  role: one(roles, {
    fields: [users.roleId],
    references: [roles.id],
  }),
  projects: many(userProjects),
}));

export const rolesRelations = relations(roles, ({many}) => ({
  users: many(users),
}));

export const projectsRelations = relations(projects, ({many}) => ({
  users: many(userProjects),
}));

export const userProjectsRelations = relations(userProjects, ({one}) => ({
  user: one(users, {
    fields: [userProjects.userId],
    references: [users.id],
  }),
  project: one(projects, {
    fields: [userProjects.projectId],
    references: [projects.id],
  }),
}));

export const requirementsRelations = relations(
  requirements,
  ({one, many}) => ({
    project: one(projects, {
      fields: [requirements.projectId],
      references: [projects.id],
    }),
    owner: one(users, {
      fields: [requirements.ownerId],
      references: [users.id],
    }),
    history: many(requirementHistory),
  }),
);

export const requirementHistoryRelations = relations(
  requirementHistory,
  ({one}) => ({
    requirement: one(requirements, {
      fields: [requirementHistory.requirementId],
      references: [requirements.id],
    }),
    actor: one(users, {
      fields: [requirementHistory.actorId],
      references: [users.id],
    }),
  }),
);

export const tasksRelations = relations(tasks, ({one}) => ({
  assignee: one(users, {
    fields: [tasks.assigneeId],
    references: [users.id],
    relationName: "taskAssignee",
  }),
  recommendedAssignee: one(users, {
    fields: [tasks.recommendedAssigneeId],
    references: [users.id],
    relationName: "taskRecommendedAssignee",
  }),
  output: one(outputs, {
    fields: [tasks.outputId],
    references: [outputs.id],
  }),
  project: one(projects, {
    fields: [tasks.projectId],
    references: [projects.id],
  }),
}));

export const testCasesRelations = relations(testCases, ({one, many}) => ({
  project: one(projects, {
    fields: [testCases.projectId],
    references: [projects.id],
  }),
  requirement: one(requirements, {
    fields: [testCases.requirementId],
    references: [requirements.id],
  }),
  task: one(tasks, {
    fields: [testCases.taskId],
    references: [tasks.id],
  }),
  creator: one(users, {
    fields: [testCases.creatorId],
    references: [users.id],
    relationName: "testCaseCreator",
  }),
  assignee: one(users, {
    fields: [testCases.assigneeId],
    references: [users.id],
    relationName: "testCaseAssignee",
  }),
  runCases: many(testRunCases),
  defects: many(defects),
}));

export const testRunsRelations = relations(testRuns, ({one, many}) => ({
  project: one(projects, {
    fields: [testRuns.projectId],
    references: [projects.id],
  }),
  triggeredBy: one(users, {
    fields: [testRuns.triggeredById],
    references: [users.id],
  }),
  runCases: many(testRunCases),
}));

export const testRunCasesRelations = relations(testRunCases, ({one}) => ({
  run: one(testRuns, {
    fields: [testRunCases.runId],
    references: [testRuns.id],
  }),
  testCase: one(testCases, {
    fields: [testRunCases.caseId],
    references: [testCases.id],
  }),
  executor: one(users, {
    fields: [testRunCases.executorId],
    references: [users.id],
  }),
}));

export const defectsRelations = relations(defects, ({one, many}) => ({
  project: one(projects, {
    fields: [defects.projectId],
    references: [projects.id],
  }),
  requirement: one(requirements, {
    fields: [defects.requirementId],
    references: [requirements.id],
  }),
  task: one(tasks, {
    fields: [defects.taskId],
    references: [tasks.id],
  }),
  testCase: one(testCases, {
    fields: [defects.testCaseId],
    references: [testCases.id],
  }),
  testRun: one(testRuns, {
    fields: [defects.testRunId],
    references: [testRuns.id],
  }),
  reporter: one(users, {
    fields: [defects.reporterId],
    references: [users.id],
    relationName: "defectReporter",
  }),
  assignee: one(users, {
    fields: [defects.assigneeId],
    references: [users.id],
    relationName: "defectAssignee",
  }),
  history: many(defectHistory),
}));

export const defectHistoryRelations = relations(defectHistory, ({one}) => ({
  defect: one(defects, {
    fields: [defectHistory.defectId],
    references: [defects.id],
  }),
  actor: one(users, {
    fields: [defectHistory.actorId],
    references: [users.id],
  }),
}));

export const versionsRelations = relations(versions, ({one, many}) => ({
  project: one(projects, {
    fields: [versions.projectId],
    references: [projects.id],
  }),
  owner: one(users, {
    fields: [versions.ownerId],
    references: [users.id],
  }),
  requirements: many(versionRequirements),
  approvals: many(versionApprovals),
}));

export const versionRequirementsRelations = relations(
  versionRequirements,
  ({one}) => ({
    version: one(versions, {
      fields: [versionRequirements.versionId],
      references: [versions.id],
    }),
    requirement: one(requirements, {
      fields: [versionRequirements.requirementId],
      references: [requirements.id],
    }),
  }),
);

export const versionApprovalsRelations = relations(
  versionApprovals,
  ({one}) => ({
    version: one(versions, {
      fields: [versionApprovals.versionId],
      references: [versions.id],
    }),
    reviewer: one(users, {
      fields: [versionApprovals.reviewerId],
      references: [users.id],
    }),
  }),
);

export const chatSessionsRelations = relations(chatSessions, ({one, many}) => ({
  user: one(users, {fields: [chatSessions.userId], references: [users.id]}),
  project: one(projects, {
    fields: [chatSessions.projectId],
    references: [projects.id],
  }),
  requirement: one(requirements, {
    fields: [chatSessions.requirementId],
    references: [requirements.id],
  }),
  messages: many(chatMessages),
}));

export const chatMessagesRelations = relations(chatMessages, ({one}) => ({
  session: one(chatSessions, {
    fields: [chatMessages.sessionId],
    references: [chatSessions.id],
  }),
}));

export const skillsRelations = relations(skills, ({one}) => ({
  creator: one(users, {fields: [skills.creatorId], references: [users.id]}),
}));

// ── Types ──────────────────────────────────────────────
export type Role = typeof roles.$inferSelect;
export type NewRole = typeof roles.$inferInsert;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type UserProject = typeof userProjects.$inferSelect;
export type NewUserProject = typeof userProjects.$inferInsert;

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
export type Requirement = typeof requirements.$inferSelect;
export type NewRequirement = typeof requirements.$inferInsert;
export type RequirementHistory = typeof requirementHistory.$inferSelect;
export type NewRequirementHistory = typeof requirementHistory.$inferInsert;
export type Conversation = typeof conversations.$inferSelect;
export type NewConversation = typeof conversations.$inferInsert;
export type Output = typeof outputs.$inferSelect;
export type NewOutput = typeof outputs.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type ProjectAnalysis = typeof projectAnalyses.$inferSelect;
export type NewProjectAnalysis = typeof projectAnalyses.$inferInsert;
export type SchedulerJob = typeof schedulerJobs.$inferSelect;
export type NewSchedulerJob = typeof schedulerJobs.$inferInsert;
export type KnowledgeEntry = typeof knowledgeEntries.$inferSelect;
export type NewKnowledgeEntry = typeof knowledgeEntries.$inferInsert;
export type KnowledgeEmbedding = typeof knowledgeEmbeddings.$inferSelect;
export type NewKnowledgeEmbedding = typeof knowledgeEmbeddings.$inferInsert;
export type CodeChunk = typeof codeChunks.$inferSelect;
export type NewCodeChunk = typeof codeChunks.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type TestCase = typeof testCases.$inferSelect;
export type NewTestCase = typeof testCases.$inferInsert;
export type TestRun = typeof testRuns.$inferSelect;
export type NewTestRun = typeof testRuns.$inferInsert;
export type TestRunCase = typeof testRunCases.$inferSelect;
export type NewTestRunCase = typeof testRunCases.$inferInsert;
export type Defect = typeof defects.$inferSelect;
export type NewDefect = typeof defects.$inferInsert;
export type DefectHistory = typeof defectHistory.$inferSelect;
export type NewDefectHistory = typeof defectHistory.$inferInsert;
export type Version = typeof versions.$inferSelect;
export type NewVersion = typeof versions.$inferInsert;
export type VersionRequirement = typeof versionRequirements.$inferSelect;
export type NewVersionRequirement = typeof versionRequirements.$inferInsert;
export type VersionApproval = typeof versionApprovals.$inferSelect;
export type NewVersionApproval = typeof versionApprovals.$inferInsert;
export type ChatSession = typeof chatSessions.$inferSelect;
export type NewChatSession = typeof chatSessions.$inferInsert;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type NewChatMessage = typeof chatMessages.$inferInsert;
export type Skill = typeof skills.$inferSelect;
export type NewSkill = typeof skills.$inferInsert;
export type Agent = typeof agents.$inferSelect;
export type NewAgent = typeof agents.$inferInsert;
export type Prototype = typeof prototypes.$inferSelect;
export type NewPrototype = typeof prototypes.$inferInsert;
export type Mcp = typeof mcps.$inferSelect;
export type NewMcp = typeof mcps.$inferInsert;
export type ProjectAgent = typeof projectAgents.$inferSelect;
export type ProjectSkill = typeof projectSkills.$inferSelect;
export type ProjectMcp = typeof projectMcps.$inferSelect;

// ── KPI & AI Usage Tracking (P5) ──────────────────────
//   ai_usage_events: append-only 事件流；ai_kpi_daily: 按用户×项目×日汇总
//   复合 KPI：TER（token 效率）/ ACR（会话活跃度）/ AOQ（成功率）

export const aiUsageKindEnum = pgEnum("ai_usage_kind", [
  "chat_message",
  "prototype",
  "analysis",
  "tool_call",
  "requirement_compile",
]);

export type AiUsageKind = (typeof aiUsageKindEnum.enumValues)[number];

export const aiUsageEvents = pgTable(
  "ai_usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: aiUsageKindEnum("kind").notNull(),
    userId: uuid("user_id").references(() => users.id, {onDelete: "set null"}),
    projectId: uuid("project_id"),
    sessionId: uuid("session_id"),
    requirementId: uuid("requirement_id"),
    tokensIn: integer("tokens_in").default(0).notNull(),
    tokensOut: integer("tokens_out").default(0).notNull(),
    durationMs: integer("duration_ms"),
    modelProvider: text("model_provider"),
    modelName: text("model_name"),
    agentId: uuid("agent_id"),
    skillName: text("skill_name"),
    success: boolean("success").default(true).notNull(),
    error: text("error"),
    metadata: jsonb("metadata").default({}).notNull(),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("ai_usage_user_idx").on(table.userId),
    index("ai_usage_project_idx").on(table.projectId),
    index("ai_usage_kind_idx").on(table.kind),
    index("ai_usage_created_idx").on(table.createdAt),
  ],
);

export const aiKpiDaily = pgTable(
  "ai_kpi_daily",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    date: date("date").notNull(),
    userId: uuid("user_id").references(() => users.id, {onDelete: "cascade"}),
    projectId: uuid("project_id"),
    chatMessageTotal: integer("chat_message_total").default(0).notNull(),
    prototypeTotal: integer("prototype_total").default(0).notNull(),
    analysisTotal: integer("analysis_total").default(0).notNull(),
    toolCallTotal: integer("tool_call_total").default(0).notNull(),
    tokensInTotal: integer("tokens_in_total").default(0).notNull(),
    tokensOutTotal: integer("tokens_out_total").default(0).notNull(),
    activeSessionCount: integer("active_session_count").default(0).notNull(),
    successCount: integer("success_count").default(0).notNull(),
    failureCount: integer("failure_count").default(0).notNull(),
    ter: real("ter"),
    acr: real("acr"),
    aoq: real("aoq"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("ai_kpi_date_idx").on(table.date),
    index("ai_kpi_user_idx").on(table.userId),
    index("ai_kpi_project_idx").on(table.projectId),
    uniqueIndex("ai_kpi_daily_uniq").on(
      table.date,
      table.userId,
      table.projectId,
    ),
  ],
);

export type AiUsageEvent = typeof aiUsageEvents.$inferSelect;
export type NewAiUsageEvent = typeof aiUsageEvents.$inferInsert;
export type AiKpiDaily = typeof aiKpiDaily.$inferSelect;

// ── MCP & Project AI Assets (P4) ──────────────────────

export const mcpTransportEnum = pgEnum("mcp_transport", ["stdio", "sse", "http"]);

export const mcps = pgTable(
  "mcps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").unique().notNull(),
    description: text("description"),
    transport: mcpTransportEnum("transport").default("stdio").notNull(),
    config: jsonb("config").default({}).notNull(),
    credentialsEncrypted: text("credentials_encrypted"),
    isEnabled: boolean("is_enabled").default(true).notNull(),
    creatorId: uuid("creator_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("mcps_creator_idx").on(table.creatorId),
    index("mcps_enabled_idx").on(table.isEnabled),
  ],
);

export const projectAgents = pgTable(
  "project_agents",
  {
    projectId: uuid("project_id")
      .references(() => projects.id, {onDelete: "cascade"})
      .notNull(),
    agentId: uuid("agent_id")
      .references(() => agents.id, {onDelete: "cascade"})
      .notNull(),
    isDefault: boolean("is_default").default(false).notNull(),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("project_agents_project_idx").on(table.projectId),
    uniqueIndex("project_agents_pk").on(table.projectId, table.agentId),
  ],
);

export const projectSkills = pgTable(
  "project_skills",
  {
    projectId: uuid("project_id")
      .references(() => projects.id, {onDelete: "cascade"})
      .notNull(),
    skillId: text("skill_id").notNull(),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("project_skills_project_idx").on(table.projectId),
    uniqueIndex("project_skills_pk").on(table.projectId, table.skillId),
  ],
);

export const projectMcps = pgTable(
  "project_mcps",
  {
    projectId: uuid("project_id")
      .references(() => projects.id, {onDelete: "cascade"})
      .notNull(),
    mcpId: uuid("mcp_id")
      .references(() => mcps.id, {onDelete: "cascade"})
      .notNull(),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("project_mcps_project_idx").on(table.projectId),
    uniqueIndex("project_mcps_pk").on(table.projectId, table.mcpId),
  ],
);

// ── spec-kit SDD（Phase A）──────────────────────────────────
//   spec_items:        从 BDD/clarify 提取的结构化规格条目
//   spec_snapshots:    compile 时冻结的 spec 快照，供 converge 对比
//   spec_links:        spec_item × task × test_case × defect 追溯矩阵
//   consistency_runs:  AI 一致性校验历史（含重试链）

export const specItemKindEnum = pgEnum("spec_item_kind", [
  "functional",
  "non_functional",
  "constraint",
  "scenario",
]);

export const specItemSourceEnum = pgEnum("spec_item_source", [
  "user",
  "clarify",
  "inferred",
]);

export const specItemStatusEnum = pgEnum("spec_item_status", [
  "active",
  "superseded",
  "dropped",
]);

export const specLinkTypeEnum = pgEnum("spec_link_type", [
  "implements",
  "verifies",
  "discovers",
  "drifts_from",
]);

export const consistencyRunTriggerEnum = pgEnum(
  "consistency_run_trigger",
  ["compile", "retry", "manual", "converge"],
);

export const consistencyRunStatusEnum = pgEnum("consistency_run_status", [
  "running",
  "passed",
  "warned",
  "failed",
  "aborted",
]);

export const specItems = pgTable(
  "spec_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requirementId: uuid("requirement_id")
      .notNull()
      .references(() => requirements.id, {onDelete: "cascade"}),
    kind: specItemKindEnum("kind").notNull(),
    code: text("code").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    acceptanceCriteria: text("acceptance_criteria").array().default([]).notNull(),
    source: specItemSourceEnum("source").default("user").notNull(),
    sourceRef: text("source_ref"),
    status: specItemStatusEnum("status").default("active").notNull(),
    supersedesId: uuid("supersedes_id"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("spec_items_requirement_idx").on(table.requirementId),
    uniqueIndex("spec_items_req_code_uq").on(
      table.requirementId,
      table.code,
    ),
  ],
);

export const specSnapshots = pgTable(
  "spec_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requirementId: uuid("requirement_id")
      .notNull()
      .references(() => requirements.id, {onDelete: "cascade"}),
    version: integer("version").notNull(),
    trigger: text("trigger").notNull(),
    specItems: jsonb("spec_items").notNull(),
    tasksSummary: jsonb("tasks_summary").notNull(),
    bddSummary: text("bdd_summary"),
    machineReport: jsonb("machine_report"),
    aiReport: jsonb("ai_report"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [index("spec_snapshots_req_version_idx").on(table.requirementId, table.version)],
);

export const specLinks = pgTable(
  "spec_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, {onDelete: "cascade"}),
    requirementId: uuid("requirement_id")
      .notNull()
      .references(() => requirements.id, {onDelete: "cascade"}),
    specItemId: uuid("spec_item_id").references(() => specItems.id, {
      onDelete: "cascade",
    }),
    taskId: uuid("task_id").references(() => tasks.id, {onDelete: "cascade"}),
    testCaseId: uuid("test_case_id").references(() => testCases.id, {
      onDelete: "cascade",
    }),
    defectId: uuid("defect_id").references(() => defects.id, {
      onDelete: "cascade",
    }),
    linkType: specLinkTypeEnum("link_type").notNull(),
    evidence: text("evidence"),
    createdBy: text("created_by").default("ai").notNull(),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("spec_links_project_idx").on(table.projectId),
    index("spec_links_spec_item_idx").on(table.specItemId),
    index("spec_links_task_idx").on(table.taskId),
    index("spec_links_test_case_idx").on(table.testCaseId),
    index("spec_links_defect_idx").on(table.defectId),
  ],
);

export const consistencyRuns = pgTable(
  "consistency_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requirementId: uuid("requirement_id")
      .notNull()
      .references(() => requirements.id, {onDelete: "cascade"}),
    outputId: uuid("output_id").references(() => outputs.id, {
      onDelete: "cascade",
    }),
    snapshotId: uuid("snapshot_id").references(() => specSnapshots.id, {
      onDelete: "set null",
    }),
    attemptNo: integer("attempt_no").default(1).notNull(),
    trigger: consistencyRunTriggerEnum("trigger").default("compile").notNull(),
    machineReport: jsonb("machine_report"),
    aiReport: jsonb("ai_report"),
    fixHints: jsonb("fix_hints"),
    status: consistencyRunStatusEnum("status").default("running").notNull(),
    durationMs: integer("duration_ms"),
    error: text("error"),
    createdAt: timestamp("created_at", {withTimezone: true})
      .defaultNow()
      .notNull(),
    completedAt: timestamp("completed_at", {withTimezone: true}),
  },
  (table) => [
    index("consistency_runs_req_created_idx").on(
      table.requirementId,
      table.createdAt,
    ),
  ],
);

// ── Relations for spec-kit tables ─────────────────────────

export const specItemsRelations = relations(specItems, ({one, many}) => ({
  requirement: one(requirements, {
    fields: [specItems.requirementId],
    references: [requirements.id],
  }),
  supersedes: one(specItems, {
    fields: [specItems.supersedesId],
    references: [specItems.id],
    relationName: "specItemVersion",
  }),
  links: many(specLinks),
}));

export const specSnapshotsRelations = relations(specSnapshots, ({one, many}) => ({
  requirement: one(requirements, {
    fields: [specSnapshots.requirementId],
    references: [requirements.id],
  }),
  consistencyRuns: many(consistencyRuns),
}));

export const specLinksRelations = relations(specLinks, ({one}) => ({
  project: one(projects, {
    fields: [specLinks.projectId],
    references: [projects.id],
  }),
  requirement: one(requirements, {
    fields: [specLinks.requirementId],
    references: [requirements.id],
  }),
  specItem: one(specItems, {
    fields: [specLinks.specItemId],
    references: [specItems.id],
  }),
  task: one(tasks, {
    fields: [specLinks.taskId],
    references: [tasks.id],
  }),
  testCase: one(testCases, {
    fields: [specLinks.testCaseId],
    references: [testCases.id],
  }),
  defect: one(defects, {
    fields: [specLinks.defectId],
    references: [defects.id],
  }),
}));

export const consistencyRunsRelations = relations(consistencyRuns, ({one}) => ({
  requirement: one(requirements, {
    fields: [consistencyRuns.requirementId],
    references: [requirements.id],
  }),
  output: one(outputs, {
    fields: [consistencyRuns.outputId],
    references: [outputs.id],
  }),
  snapshot: one(specSnapshots, {
    fields: [consistencyRuns.snapshotId],
    references: [specSnapshots.id],
  }),
}));

// ── Type exports for spec-kit tables ─────────────────────

export type SpecItem = typeof specItems.$inferSelect;
export type NewSpecItem = typeof specItems.$inferInsert;
export type SpecSnapshot = typeof specSnapshots.$inferSelect;
export type NewSpecSnapshot = typeof specSnapshots.$inferInsert;
export type SpecLink = typeof specLinks.$inferSelect;
export type NewSpecLink = typeof specLinks.$inferInsert;
export type ConsistencyRun = typeof consistencyRuns.$inferSelect;
export type NewConsistencyRun = typeof consistencyRuns.$inferInsert;
export type SpecItemKind = (typeof specItemKindEnum.enumValues)[number];
export type SpecLinkType = (typeof specLinkTypeEnum.enumValues)[number];
export type ConsistencyRunStatus =
  (typeof consistencyRunStatusEnum.enumValues)[number];
