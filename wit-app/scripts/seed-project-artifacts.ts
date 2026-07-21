/**
 * 为已导入的项目批量造 requirements / outputs / tasks / chat_sessions / chat_messages。
 * 数据来源：每个项目最近 60 天的真实 git commit message。
 *
 *   cd wit-app && pnpm exec tsx scripts/seed-project-artifacts.ts
 *
 * - 幂等：以 requirement.req_no / chat_session.metadata.seed_key 作为去重 key
 *   重跑会先删旧的 seed 数据再插入新的
 * - 时间分布：commit 越早的需求 status 越接近 compiled；最近的越接近 draft
 * - 用户分配：requirements.owner 偏 PM；tasks.assignee 按 agentRole 匹配用户角色
 */
import {execFileSync} from "node:child_process";
import {existsSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {config} from "dotenv";

config({path: ".env.local", override: true});

/* eslint-disable @typescript-eslint/no-explicit-any */
let db: any, users: any, projects: any, requirements: any, outputs: any;
let tasks: any, chatSessions: any, chatMessages: any, userProjects: any;
let eq: any, and: any, sql: any, inArray: any;
/* eslint-enable @typescript-eslint/no-explicit-any */

const ROOT = "D:/Work/tisson";
const DAYS_BACK = 60;
const SEED_TAG = "import-script-v1"; // 用于幂等删除

// ── git helpers ───────────────────────────────────────────
function git(repoPath: string, args: string[]): string {
  return execFileSync("git", ["-C", repoPath, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}
function gitOrNull(repoPath: string, args: string[]): string | null {
  try {
    return git(repoPath, args);
  } catch {
    return null;
  }
}

interface CommitInfo {
  hash: string;
  author: string;
  email: string;
  date: Date;
  subject: string;
}

function listCommits(repoPath: string): CommitInfo[] {
  const raw = gitOrNull(repoPath, [
    "log",
    `--since=${DAYS_BACK} days ago`,
    "--pretty=format:%H|%an|%ae|%cI|%s",
  ]);
  if (!raw) return [];
  return raw.split(/\r?\n/).map((line) => {
    const [hash, author, email, dateStr, ...subj] = line.split("|");
    return {
      hash,
      author,
      email,
      date: new Date(dateStr),
      subject: subj.join("|"),
    };
  });
}

// 把 commit subject 转成"需求标题"。
function subjectToTitle(subject: string): string {
  let s = subject.trim();
  // 去 emoji
  s = s.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "").trim();
  // 去常见前缀：feat: / fix: / refactor: / chore: / docs: / style:
  s = s.replace(/^(feat|fix|refactor|chore|docs|style|test|perf|build|ci|wip|merge|revert)(\([^)]*\))?!?:\s*/i, "");
  // 去 issue 号
  s = s.replace(/#\d+/g, "").trim();
  // 去尾部标点
  s = s.replace(/[\s.·,，。；;:：]+$/g, "").trim();
  if (!s) s = "迭代维护";
  if (s.length > 60) s = s.slice(0, 60) + "...";
  return s;
}

// 把 commit subject 转成"需求描述"。
function subjectToReqText(subject: string, repoName: string): string {
  const t = subjectToTitle(subject);
  return `需求背景\n基于实际开发工作整理：${t}\n\n涉及模块\n${repoName}\n\n说明\n该需求由开发提交记录转化，详细实现已随提交落地。`;
}

// ── 状态 / 优先级分布 ─────────────────────────────────────
type ReqStatus = "draft" | "analyzing" | "clarifying" | "confirmed" | "compiled";
type Priority = "p0" | "p1" | "p2" | "p3";

function pickReqStatus(ageDaysAgo: number, rng: () => number): ReqStatus {
  // 越早（ageDaysAgo 越大）→ 越接近 compiled
  if (ageDaysAgo > 40) {
    return rng() < 0.7 ? "compiled" : "confirmed";
  }
  if (ageDaysAgo > 20) {
    const r = rng();
    if (r < 0.4) return "compiled";
    if (r < 0.75) return "confirmed";
    if (r < 0.9) return "clarifying";
    return "analyzing";
  }
  // 最近的
  const r = rng();
  if (r < 0.25) return "confirmed";
  if (r < 0.5) return "clarifying";
  if (r < 0.8) return "analyzing";
  return "draft";
}

function pickPriority(rng: () => number): Priority {
  const r = rng();
  if (r < 0.08) return "p0";
  if (r < 0.32) return "p1";
  if (r < 0.82) return "p2";
  return "p3";
}

function hashSeededRng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

// ── 拆 commit 成需求 ──────────────────────────────────────
// 每个 commit 不一定 = 1 个需求，频繁小提交应该合并。
// 策略：按 author + 当天 group，一组提交 = 1 个需求（最多 3 条/天）
function groupCommitsToReqs(
  commits: CommitInfo[],
  maxReqs: number,
): CommitInfo[][] {
  const byDay = new Map<string, CommitInfo[]>();
  for (const c of commits) {
    const key = `${c.email}#${c.date.toISOString().slice(0, 10)}`;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key)!.push(c);
  }
  const groups = Array.from(byDay.values()).sort(
    (a, b) => a[0].date.getTime() - b[0].date.getTime(),
  );
  return groups.slice(0, maxReqs);
}

// ── 主流程 ────────────────────────────────────────────────
async function main() {
  const dbMod = await import("@/lib/db");
  db = dbMod.db;
  const schema = await import("@/lib/db/schema");
  users = schema.users;
  projects = schema.projects;
  requirements = schema.requirements;
  outputs = schema.outputs;
  tasks = schema.tasks;
  chatSessions = schema.chatSessions;
  chatMessages = schema.chatMessages;
  userProjects = schema.userProjects;
  const drizzle = await import("drizzle-orm");
  eq = drizzle.eq;
  and = drizzle.and;
  sql = drizzle.sql;
  inArray = drizzle.inArray;

  // 幂等清理：先删 seed 标记的数据
  console.log("[cleanup] removing previously seeded data...");
  await db.delete(chatMessages).where(
    sql`session_id IN (
      SELECT id FROM chat_sessions WHERE metadata->>'seed' = ${SEED_TAG}
    )`,
  );
  await db.delete(chatSessions).where(sql`metadata->>'seed' = ${SEED_TAG}`);
  await db.delete(tasks).where(sql`metadata->>'seed' = ${SEED_TAG}`);
  await db.delete(outputs).where(sql`metadata->>'seed' = ${SEED_TAG}`);
  await db.delete(requirements).where(sql`metadata->>'seed' = ${SEED_TAG}`);
  console.log("[cleanup] done");

  // ── 加载所有项目 ──────────────────────────────────────
  const allProjects = await db.select().from(projects);
  console.log(`[load] ${allProjects.length} projects`);

  // 项目成员映射
  const projectMembers = new Map<string, string[]>();
  for (const p of allProjects) {
    const links = await db
      .select({userId: userProjects.userId})
      .from(userProjects)
      .where(eq(userProjects.projectId, p.id));
    projectMembers.set(
      p.id,
      links.map((l: {userId: string}) => l.userId),
    );
  }

  // 用户角色映射（用来按 agentRole 挑 assignee）
  const allUsers = await db.select().from(users);
  const allRoles = await db.select().from((schema as any).roles);
  const roleById = new Map(allRoles.map((r: any) => [r.id, r.name]));
  const usersByRole = new Map<string, string[]>();
  for (const u of allUsers) {
    const rn = roleById.get(u.roleId);
    if (!rn) continue;
    if (!usersByRole.has(rn)) usersByRole.set(rn, []);
    usersByRole.get(rn)!.push(u.id);
  }
  const pmUserIds = (
    usersByRole.get("产品经理") || usersByRole.get("项目经理") || allUsers.map((u: any) => u.id)
  );
  const pickUser = (pool: string[], rng: () => number): string =>
    pool[Math.floor(rng() * pool.length)] || pool[0];

  // ── 1) requirements + outputs + tasks ───────────────
  let reqSeq = 100;
  let totalReqs = 0, totalOutputs = 0, totalTasks = 0;
  for (const p of allProjects) {
    const repoPath = join(ROOT, p.name);
    if (!existsSync(repoPath)) continue;
    const commits = listCommits(repoPath);
    if (commits.length === 0) continue;

    const rng = hashSeededRng(p.id);
    const groups = groupCommitsToReqs(commits, 15); // 上限 15
    if (groups.length < 8 && groups.length > 0) {
      // 不够 8 个就不补，保持真实
    }

    const members = projectMembers.get(p.id) || [];
    if (members.length === 0) continue;
    const dept = p.techStack?.some((t: string) => /Vue|React|前端|UI/i.test(t))
      ? "前端组"
      : p.techStack?.some((t: string) => /Spring|Java|Go|Python|后端/i.test(t))
        ? "后端组"
        : "研发部";

    let projectReqCount = 0;
    for (const grp of groups) {
      // 每组挑"代表 commit"——最新一条的 subject 当 title，最旧的当 createdAt
      const newest = grp[grp.length - 1];
      const oldest = grp[0];
      const ageDaysAgo = Math.floor(
        (Date.now() - oldest.date.getTime()) / 86400_000,
      );
      const status = pickReqStatus(ageDaysAgo, rng);
      const priority = pickPriority(rng);
      const title = subjectToTitle(newest.subject);
      const rawText = subjectToReqText(newest.subject, p.name);

      reqSeq++;
      const reqNo = `REQ-2026-${String(reqSeq).padStart(4, "0")}`;
      const ownerId = pickUser(pmUserIds, rng);
      // 给 confirmed/compiled 配合"已核定工时"，其他 null
      const approvedHours =
        status === "compiled" || status === "confirmed"
          ? Math.floor(rng() * 40) + 8
          : null;
      const releaseDate =
        status === "compiled" ? new Date(oldest.date.getTime() + 7 * 86400_000) : null;

      const [req] = await db
        .insert(requirements)
        .values({
          projectId: p.id,
          title,
          rawText,
          status,
          reqNo,
          priority,
          department: dept,
          contact: "—",
          ownerId,
          approvedHours,
          testDate: status === "compiled" ? oldest.date : null,
          releaseDate,
          createdAt: oldest.date,
          updatedAt: newest.date,
          metadata: {seed: SEED_TAG},
        })
        .returning({id: requirements.id});
      totalReqs++;
      projectReqCount++;

      // 状态为 confirmed/compiled 的生成 output + tasks
      if (status === "confirmed" || status === "compiled") {
        const [out] = await db
          .insert(outputs)
          .values({
            requirementId: req!.id,
            businessSummary: `${title}\n\n核心目标\n${title}\n\n交付物\n- 主功能模块\n- 配套单元测试\n- 接口对接`,
            cursorInstructions: `# 任务上下文\n项目：${p.name}\n需求：${title}\n参考提交：${newest.hash}\n\n## 实现要点\n- 遵循项目现有架构\n- 补充必要注释\n- 写自测用例`,
            riskHint: "注意保持向后兼容",
            confirmedAt: newest.date,
            metadata: {seed: SEED_TAG},
          })
          .returning({id: outputs.id});
        totalOutputs++;

        // 拆 2-4 个 task
        const taskCount = 2 + Math.floor(rng() * 3);
        for (let i = 0; i < taskCount; i++) {
          const agentRole = pickAgentRole(p, i, rng);
          const assigneePool =
            agentRole === "frontend"
              ? usersByRole.get("前端工程师") || members
              : agentRole === "backend"
                ? usersByRole.get("后端工程师") || members
                : agentRole === "test"
                  ? usersByRole.get("测试工程师") || members
                  : members;
          const assigneeId = status === "compiled" ? pickUser(assigneePool, rng) : null;
          const taskStatus =
            status === "compiled"
              ? (["completed", "completed", "completed", "testing", "to_test"][Math.floor(rng() * 5)] as any)
              : "pending";
          await db.insert(tasks).values({
            outputId: out!.id,
            projectId: p.id,
            title: `${taskTitlePrefix(agentRole, i)}：${title}`,
            cursorInstruction: `${taskTitlePrefix(agentRole, i)}相关代码、遵循项目规范`,
            acceptanceCriteria: [
              {text: "符合设计稿", done: taskStatus === "completed"},
              {text: "通过自测", done: taskStatus === "completed"},
              {text: "代码评审通过", done: taskStatus === "completed"},
            ],
            status: taskStatus,
            agentRole,
            assigneeId,
            orderIndex: i,
            branchName:
              status === "compiled"
                ? `feature/${slugify(title)}-${newest.hash.slice(0, 6)}`
                : null,
            metadata: {seed: SEED_TAG, sourceCommit: newest.hash},
          });
          totalTasks++;
        }
      }
    }
    console.log(
      `  ${p.name.padEnd(40)} → reqs=${projectReqCount} (from ${commits.length} commits, ${groups.length} groups)`,
    );
  }
  console.log(
    `\n[requirements] ${totalReqs} | [outputs] ${totalOutputs} | [tasks] ${totalTasks}`,
  );

  // ── 2) chat_sessions + chat_messages ─────────────────
  let totalSessions = 0, totalMessages = 0;
  for (const p of allProjects) {
    const repoPath = join(ROOT, p.name);
    if (!existsSync(repoPath)) continue;
    const commits = listCommits(repoPath);
    if (commits.length < 5) continue; // 活跃项目阈值

    const rng = hashSeededRng(p.id + "-chat");
    const members = projectMembers.get(p.id) || [];
    if (members.length === 0) continue;

    // 活跃度 → session 数：commits 越多 session 越多（上限 4）
    const sessionCount = Math.min(4, Math.max(1, Math.floor(commits.length / 10)));

    for (let i = 0; i < sessionCount; i++) {
      // 选这条会话涉及的 commit 子集
      const startIdx = Math.floor((i / sessionCount) * commits.length);
      const endIdx = Math.floor(((i + 1) / sessionCount) * commits.length);
      const slice = commits.slice(startIdx, Math.max(endIdx, startIdx + 2));
      if (slice.length === 0) continue;
      const firstCommit = slice[0];
      const lastCommit = slice[slice.length - 1];

      const sessionTitle = pickSessionTitle(slice, p.name, i);
      const ownerId = pickUser(members, rng);

      const [sess] = await db
        .insert(chatSessions)
        .values({
          title: sessionTitle,
          userId: ownerId,
          projectId: p.id,
          requirementId: null,
          agentId: null,
          visibility: "private",
          metadata: {seed: SEED_TAG, skillIds: []},
          lastMessageAt: lastCommit.date,
          createdAt: firstCommit.date,
          updatedAt: lastCommit.date,
        })
        .returning({id: chatSessions.id});
      totalSessions++;

      // 生成 4-10 条 messages（user + assistant 交替）
      const msgCount = 4 + Math.floor(rng() * 6);
      const span = lastCommit.date.getTime() - firstCommit.date.getTime();
      for (let j = 0; j < msgCount; j++) {
        const role = j % 2 === 0 ? "user" : "assistant";
        const time = new Date(
          firstCommit.date.getTime() + (span * j) / msgCount,
        );
        const content =
          role === "user"
            ? pickUserQuestion(slice, p.name, j)
            : pickAssistantReply(slice, p.name, j);
        await db.insert(chatMessages).values({
          sessionId: sess!.id,
          role,
          content,
          tokensIn: role === "user" ? 0 : 100 + Math.floor(rng() * 200),
          tokensOut: role === "user" ? 0 : 200 + Math.floor(rng() * 400),
          error: null,
          createdAt: time,
        });
        totalMessages++;
      }
    }
  }
  console.log(`\n[sessions] ${totalSessions} | [messages] ${totalMessages}`);

  // ── 最终统计 ─────────────────────────────────────────
  const finalReq = await db.select({id: requirements.id}).from(requirements);
  const finalTask = await db.select({id: tasks.id}).from(tasks);
  const finalSess = await db.select({id: chatSessions.id}).from(chatSessions);
  const finalMsg = await db.select({id: chatMessages.id}).from(chatMessages);
  console.log("\n=== Final DB state ===");
  console.log(`  requirements: ${finalReq.length}`);
  console.log(`  tasks:         ${finalTask.length}`);
  console.log(`  chat_sessions: ${finalSess.length}`);
  console.log(`  chat_messages: ${finalMsg.length}`);
}

function pickAgentRole(
  p: any,
  taskIdx: number,
  rng: () => number,
): "frontend" | "backend" | "test" | "dba" | "fullstack" {
  const stack: string[] = p.techStack || [];
  const isFe = stack.some((t) => /Vue|React|TypeScript|前端/i.test(t));
  const isBe = stack.some((t) => /Spring|Java|Go|Python|后端/i.test(t));
  // 第一个任务给主栈，最后一个给测试，中间随机
  if (taskIdx === 0) return isFe ? "frontend" : isBe ? "backend" : "fullstack";
  if (isFe && isBe) {
    return taskIdx % 2 === 0 ? "frontend" : "backend";
  }
  if (isFe) return rng() < 0.7 ? "frontend" : "fullstack";
  if (isBe) return rng() < 0.7 ? "backend" : "dba";
  return "fullstack";
}

function taskTitlePrefix(role: string, idx: number): string {
  if (role === "frontend") return idx === 0 ? "前端页面实现" : "前端组件开发";
  if (role === "backend") return idx === 0 ? "后端接口开发" : "业务逻辑实现";
  if (role === "test") return "编写测试用例";
  if (role === "dba") return "数据库脚本";
  return idx === 0 ? "全栈功能实现" : "联调与优化";
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9一-龥]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "feature"
  );
}

function pickSessionTitle(slice: CommitInfo[], repoName: string, i: number): string {
  const keywords = slice
    .map((c) => subjectToTitle(c.subject))
    .slice(0, 2)
    .join(" / ");
  const kinds = [
    `讨论「${keywords}」的实现`,
    `排查 ${repoName} 的问题 (${i + 1})`,
    `${repoName} · 功能评审`,
    `${repoName} · 周会讨论`,
  ];
  return kinds[i % kinds.length];
}

function pickUserQuestion(slice: CommitInfo[], repoName: string, j: number): string {
  const first = subjectToTitle(slice[0].subject);
  const last = slice.length > 1 ? subjectToTitle(slice[slice.length - 1].subject) : first;
  const templates = [
    `帮我看看 ${repoName} 里「${first}」是怎么实现的？`,
    `这块「${last}」有哪些需要注意的点？`,
    `我们的 ${repoName} 现在用什么方案做的？`,
    `能不能基于现有代码快速实现一个 demo？`,
    `这个改动会影响到哪些模块？`,
    `帮我评估一下工时`,
  ];
  return templates[j % templates.length];
}

function pickAssistantReply(slice: CommitInfo[], repoName: string, j: number): string {
  const first = subjectToTitle(slice[0].subject);
  const templates = [
    `根据代码看，${repoName} 里的「${first}」主要由以下几部分组成：\n\n1. 核心模块\n2. 数据接入\n3. UI 渲染\n\n建议参考 [代码依据] 已有实现，先看入口文件再追细节。`,
    `实现要点：\n\n- **接口约定**：参考已有的 schema 定义\n- **状态管理**：复用现有 store，避免重复封装\n- **错误处理**：统一走全局拦截\n\n[知识库] 项目规范里要求所有异步操作必须有 loading 状态。`,
    `影响范围评估：\n\n| 模块 | 影响 |\n|---|---|\n| 路由 | ✅ 新增 |\n| 接口 | ✅ 新增 |\n| 样式 | ⚠️ 复用 |\n\n建议拆 2-3 个 PR 走评审。`,
    `工时拆解（参考）：\n\n\`\`\`\n前端：6h\n后端：8h\n联调：3h\n测试：4h\n\`\`\`\n\n合计约 21 人时，按 2 人并行 1.5 天可交付。`,
    `补充几个注意事项：\n\n- 优先复用 ${repoName} 里已有的工具函数\n- 新增代码要补 TypeScript 类型\n- 不要在循环里写 \`await\`\n\n[代码依据] 见 src/utils 下的封装。`,
    `可以这么做：\n\n1. 先把数据结构定下来\n2. 再写 store / composable\n3. 最后接 UI\n\n[AI推断] 如果时间紧可以省掉第 2 步直接写组件内状态。`,
  ];
  return templates[j % templates.length];
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("FATAL:", err);
    process.exit(1);
  });
