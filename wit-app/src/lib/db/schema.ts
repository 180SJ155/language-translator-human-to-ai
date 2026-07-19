import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  pgEnum,
  integer,
  boolean,
  index,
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
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
});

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
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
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
  orderIndex: integer("order_index").default(0).notNull(),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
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

// ── Knowledge Base ────────────────────────────────────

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
