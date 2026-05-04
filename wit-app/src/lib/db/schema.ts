import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  pgEnum,
  integer,
  boolean,
} from "drizzle-orm/pg-core";

// ── Enums ──────────────────────────────────────────────
export const requirementStatusEnum = pgEnum("requirement_status", [
  "draft",
  "analyzing",
  "clarifying",
  "confirmed",
  "compiled",
]);

export const conversationRoleEnum = pgEnum("conversation_role", [
  "system",
  "assistant",
  "user",
]);

export const taskStatusEnum = pgEnum("task_status", [
  "pending",
  "in_progress",
  "completed",
]);

// ── Tables ─────────────────────────────────────────────

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  techStack: jsonb("tech_stack").$type<string[]>().default([]),
  fileTree: text("file_tree"),
  fileTreeParsed: jsonb("file_tree_parsed"),
  createdAt: timestamp("created_at", {withTimezone: true})
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", {withTimezone: true})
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

// ── Types ──────────────────────────────────────────────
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
