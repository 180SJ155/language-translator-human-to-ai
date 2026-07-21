/**
 * 把 D:/Work/tisson 下最近 60 天活跃的 git 仓库批量导入为 wit-app 项目。
 *
 *   cd wit-app && pnpm exec tsx scripts/import-tisson-repos.ts
 *
 * - repo_url 取 git remote get-url origin（无 origin 留空）
 * - 新增细分角色 + 编造用户（产品/前端/后端/测试/UI/项目经理）
 * - 项目按 tech_stack 倾向分配 3-5 个用户
 * - 已存在的同名 project 跳过
 * - 已存在的同 email user 跳过
 */
import {execFileSync} from "node:child_process";
import {existsSync, readFileSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {config} from "dotenv";

// 必须在 import @/lib/db 之前加载，否则 DATABASE_URL 未注入
config({path: ".env.local", override: true});

// 这些依赖 DB 的模块在 main() 里动态加载，确保 DATABASE_URL 已注入
/* eslint-disable @typescript-eslint/no-explicit-any */
let db: any;
let users: any;
let roles: any;
let projects: any;
let userProjects: any;
let bcrypt: any;
let eq: any;
/* eslint-enable @typescript-eslint/no-explicit-any */

const ROOT = "D:/Work/tisson";
const DAYS_BACK = 60;
const DEFAULT_PASSWORD = "Test@2026";

// ── git helper ────────────────────────────────────────────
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

function getOriginUrl(repoPath: string): string | null {
  // 优先 origin，依次 fallback 到其他 remote
  const origin = gitOrNull(repoPath, ["remote", "get-url", "origin"]);
  if (origin) return origin.trim();
  const remotes = gitOrNull(repoPath, ["remote"]);
  if (!remotes) return null;
  const first = remotes.split(/\r?\n/)[0];
  if (!first) return null;
  return gitOrNull(repoPath, ["remote", "get-url", first]);
}

// ── tech stack ────────────────────────────────────────────
function detectTechStack(repoPath: string): {
  stack: string[];
  kind: "frontend" | "backend" | "fullstack" | "mobile" | "other";
} {
  const stack = new Set<string>();
  let kind: "frontend" | "backend" | "fullstack" | "mobile" | "other" = "other";

  const pkg = join(repoPath, "package.json");
  if (existsSync(pkg)) {
    try {
      const j = JSON.parse(readFileSync(pkg, "utf8"));
      const deps = {...j.dependencies, ...j.devDependencies};
      if (deps.vue) stack.add("Vue");
      if (deps.react) stack.add("React");
      if (deps.next) stack.add("Next.js");
      if (deps.nuxt) stack.add("Nuxt");
      if (deps["react-native"]) {
        stack.add("React Native");
        kind = "mobile";
      }
      if (deps.vite) stack.add("Vite");
      if (deps.webpack) stack.add("Webpack");
      if (deps.typescript) stack.add("TypeScript");
      if (deps.tailwindcss) stack.add("TailwindCSS");
      if (deps.element_plus || deps["element-plus"]) stack.add("Element Plus");
      if (deps["ant-design-vue"] || deps.antd || deps["ant-design"]) {
        stack.add("Ant Design");
      }
      if (deps.pinia) stack.add("Pinia");
      if (deps.vuex) stack.add("Vuex");
      if (deps.express || deps.nestjs || deps.koa) {
        stack.add("Node");
      }
      if (kind === "other") {
        if (deps.express || deps.nestjs || deps.koa) kind = "backend";
        else kind = "frontend";
      }
    } catch {
      /* ignore */
    }
  }

  const pom = join(repoPath, "pom.xml");
  if (existsSync(pom)) {
    stack.add("Java");
    const c = readFileSync(pom, "utf8");
    if (c.includes("spring-boot")) stack.add("Spring Boot");
    if (c.includes("mybatis")) stack.add("MyBatis");
    if (kind === "other" || kind === "frontend") kind = "backend";
    else if (kind === "frontend") kind = "fullstack";
  }

  if (existsSync(join(repoPath, "go.mod"))) {
    stack.add("Go");
    if (kind === "other") kind = "backend";
  }
  if (
    existsSync(join(repoPath, "requirements.txt")) ||
    existsSync(join(repoPath, "pyproject.toml"))
  ) {
    stack.add("Python");
    if (kind === "other") kind = "backend";
  }
  if (existsSync(join(repoPath, "pubspec.yaml"))) {
    stack.add("Flutter");
    kind = "mobile";
  }

  // 检测全栈：同时有前后端目录特征
  if (kind === "frontend") {
    if (
      existsSync(join(repoPath, "server")) ||
      existsSync(join(repoPath, "backend")) ||
      existsSync(join(repoPath, "api"))
    ) {
      kind = "fullstack";
    }
  }

  return {stack: Array.from(stack), kind};
}

// ── description ───────────────────────────────────────────
function extractReadmeDescription(repoPath: string): string | null {
  for (const f of ["README.md", "README.MD", "readme.md", "README_zh.md", "README.zh-CN.md"]) {
    const p = join(repoPath, f);
    if (!existsSync(p)) continue;
    try {
      const raw = readFileSync(p, "utf8");
      const lines = raw.split(/\r?\n/);
      const desc: string[] = [];
      let seenTitle = false;
      for (const ln of lines) {
        const t = ln.trim();
        if (!t) {
          if (desc.length > 0) break;
          continue;
        }
        if (t.startsWith("#")) {
          if (!seenTitle) {
            seenTitle = true;
            continue;
          }
          break;
        }
        if (t.startsWith("![") || t.startsWith("[![")) continue;
        if (t.startsWith("<")) continue;
        desc.push(t);
        if (desc.join("").length > 240) break;
      }
      if (desc.length > 0) return desc.join(" ").slice(0, 280);
    } catch {
      /* ignore */
    }
  }
  return null;
}

function descFromCommits(repoPath: string): string | null {
  const log = gitOrNull(repoPath, [
    "log",
    `--since=${DAYS_BACK} days ago`,
    "--pretty=format:%s",
    "-n",
    "5",
  ]);
  if (!log) return null;
  const first = log.split(/\r?\n/)[0].slice(0, 80);
  return `近期工作：${first} 等`;
}

// ── scan ──────────────────────────────────────────────────
interface ScannedRepo {
  name: string;
  description: string;
  techStack: string[];
  kind: "frontend" | "backend" | "fullstack" | "mobile" | "other";
  repoUrl: string | null;
  repoBranch: string;
  firstCommitAt: Date;
  lastCommitAt: Date;
  commitCount60d: number;
  authors: string[];
}

function scanAllRepos(): ScannedRepo[] {
  const all = readdirSync(ROOT, {withFileTypes: true})
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  const repos: ScannedRepo[] = [];
  const sinceIso = new Date(Date.now() - DAYS_BACK * 86400 * 1000)
    .toISOString()
    .slice(0, 10);

  for (const name of all) {
    const repoPath = join(ROOT, name);
    if (!existsSync(join(repoPath, ".git"))) continue;

    const lastIso = gitOrNull(repoPath, ["log", "-1", "--pretty=format:%cI"]);
    if (!lastIso) continue; // 空仓库
    const firstIsoRaw = gitOrNull(repoPath, [
      "--no-pager",
      "log",
      "--reverse",
      "--pretty=format:%cI",
    ]);
    const firstIso = firstIsoRaw ? firstIsoRaw.split(/\r?\n/)[0] : lastIso;

    const recent = gitOrNull(repoPath, ["log", `--since=${sinceIso}`, "--oneline"]);
    const count = recent ? recent.split(/\r?\n/).length : 0;
    if (count === 0) continue;

    const branch =
      gitOrNull(repoPath, ["branch", "--show-current"]) || "main";
    const repoUrl = getOriginUrl(repoPath);
    const {stack, kind} = detectTechStack(repoPath);
    const desc =
      extractReadmeDescription(repoPath) ||
      descFromCommits(repoPath) ||
      `来自仓库 ${name}（${count} 次提交）`;

    // 取最近贡献者（去重，最多 5 个）
    const authorsRaw = gitOrNull(repoPath, [
      "log",
      `--since=${sinceIso}`,
      "--pretty=format:%an",
    ]);
    const authors = authorsRaw
      ? Array.from(new Set(authorsRaw.split(/\r?\n/))).slice(0, 5)
      : [];

    repos.push({
      name,
      description: desc,
      techStack: stack,
      kind,
      repoUrl,
      repoBranch: branch,
      firstCommitAt: new Date(firstIso),
      lastCommitAt: new Date(lastIso),
      commitCount60d: count,
      authors,
    });
  }

  repos.sort((a, b) => b.commitCount60d - a.commitCount60d);
  return repos;
}

// ── 角色与用户 ────────────────────────────────────────────
const SEED_ROLES = [
  {name: "前端工程师", permissions: {code_copy: true, task_view: true, ai_chat: true}},
  {name: "后端工程师", permissions: {code_copy: true, task_view: true, ai_chat: true}},
  {name: "测试工程师", permissions: {test_manage: true, task_view: true, ai_chat: true}},
  {name: "UI 设计师", permissions: {view_only: true, ai_chat: true}},
  {name: "项目经理", permissions: {project_manage: true, requirement_create: true, ai_chat: true}},
];

const SEED_USERS = [
  {username: "李舒静", email: "lishujing@company.com", role: "前端工程师"},
  {username: "黄志强", email: "huangzq@company.com", role: "前端工程师"},
  {username: "王晓东", email: "wangxd@company.com", role: "后端工程师"},
  {username: "林佳佳", email: "linjj@company.com", role: "后端工程师"},
  {username: "张明", email: "zhangming@company.com", role: "产品经理"},
  {username: "陈思琪", email: "chensq@company.com", role: "UI 设计师"},
  {username: "刘洋", email: "liuyang@company.com", role: "测试工程师"},
  {username: "周建华", email: "zhoujh@company.com", role: "项目经理"},
];

// ── 分配策略 ──────────────────────────────────────────────
function pickUsersForRepo(
  repo: ScannedRepo,
  usersByRole: Record<string, typeof users.$inferSelect[]>,
  rng: () => number,
): string[] {
  const picked = new Set<string>();
  const add = (role: string, count: number) => {
    const pool = usersByRole[role] || [];
    if (pool.length === 0) return;
    // 稳定 hash：用 repo.name 的 hash 选起始索引
    const start = Math.floor(rng() * pool.length);
    for (let i = 0; i < count && i < pool.length; i++) {
      picked.add(pool[(start + i) % pool.length].id);
    }
  };

  switch (repo.kind) {
    case "frontend":
      add("前端工程师", 2);
      add("UI 设计师", 1);
      add("产品经理", 1);
      add("测试工程师", 1);
      break;
    case "backend":
      add("后端工程师", 2);
      add("产品经理", 1);
      add("测试工程师", 1);
      break;
    case "fullstack":
      add("前端工程师", 1);
      add("后端工程师", 2);
      add("测试工程师", 1);
      add("项目经理", 1);
      break;
    case "mobile":
      add("前端工程师", 2);
      add("UI 设计师", 1);
      add("测试工程师", 1);
      add("产品经理", 1);
      break;
    default:
      add("后端工程师", 1);
      add("前端工程师", 1);
      add("测试工程师", 1);
      add("项目经理", 1);
      break;
  }
  return Array.from(picked);
}

// 简单字符串 → 0..1 的稳定 hash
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

// ── main ─────────────────────────────────────────────────
async function main() {
  // 动态加载 DB 相关模块（此时 DATABASE_URL 已注入）
  const dbMod = await import("@/lib/db");
  db = dbMod.db;
  const schema = await import("@/lib/db/schema");
  users = schema.users;
  roles = schema.roles;
  projects = schema.projects;
  userProjects = schema.userProjects;
  bcrypt = (await import("bcryptjs")).default;
  eq = (await import("drizzle-orm")).eq;

  console.log("Scanning repos...");
  const repos = scanAllRepos();
  console.log(`Found ${repos.length} active repos (last ${DAYS_BACK} days)`);
  console.log("Top 10:");
  repos.slice(0, 10).forEach((r) => {
    console.log(
      `  ${String(r.commitCount60d).padStart(3)} | ${r.name.padEnd(40)} | ${r.kind.padEnd(10)} | ${r.techStack.join("/") || "?"} | ${r.repoUrl || "(no remote)"}`,
    );
  });
  console.log("");

  // ── 角色补齐 ──────────────────────────────────────────
  console.log("Ensuring roles...");
  const allRoles = await db.select().from(roles);
  const roleByName = new Map(allRoles.map((r) => [r.name, r]));
  for (const r of SEED_ROLES) {
    if (!roleByName.has(r.name)) {
      const [created] = await db
        .insert(roles)
        .values({
          name: r.name,
          isSystem: false,
          permissions: r.permissions,
        })
        .returning();
      roleByName.set(r.name, created!);
      console.log(`  + role: ${r.name}`);
    }
  }

  // ── 用户补齐 ──────────────────────────────────────────
  console.log("Ensuring users...");
  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);
  for (const u of SEED_USERS) {
    const existing = await db
      .select()
      .from(users)
      .where(eq(users.email, u.email))
      .limit(1);
    if (existing.length > 0) {
      // 已存在：补 role（如果没设的话）
      if (!existing[0].roleId) {
        const r = roleByName.get(u.role);
        if (r) {
          await db
            .update(users)
            .set({roleId: r.id, status: "active"})
            .where(eq(users.id, existing[0].id));
          console.log(`  ~ user: ${u.username} (updated role)`);
        }
      }
      continue;
    }
    const r = roleByName.get(u.role);
    if (!r) {
      console.warn(`  ! missing role for ${u.username}: ${u.role}`);
      continue;
    }
    await db.insert(users).values({
      username: u.username,
      email: u.email,
      passwordHash,
      roleId: r.id,
      status: "active",
    });
    console.log(`  + user: ${u.username} (${u.role})`);
  }

  // 重查所有用户，按 role 分组
  const allUsers = await db.select().from(users);
  const usersByRole: Record<string, typeof users.$inferSelect[]> = {};
  for (const u of allUsers) {
    const roleName = allRoles.find((r) => r.id === u.roleId)?.name;
    // 新加的角色也要查
    const r = roleByName.get("") ; // placeholder to keep TS happy
    void r;
  }
  // 简化：用 role_id 反查
  const roleById = new Map([...allRoles, ...Array.from(roleByName.values())].map((r) => [r.id, r.name]));
  for (const u of allUsers) {
    const rn = roleById.get(u.roleId);
    if (!rn) continue;
    if (!usersByRole[rn]) usersByRole[rn] = [];
    usersByRole[rn].push(u);
  }

  // ── 插入 projects ────────────────────────────────────
  console.log("\nInserting projects...");
  let insertedProjects = 0;
  let skippedProjects = 0;
  for (const repo of repos) {
    const existing = await db
      .select({id: projects.id})
      .from(projects)
      .where(eq(projects.name, repo.name))
      .limit(1);
    if (existing.length > 0) {
      skippedProjects++;
      continue;
    }
    const [proj] = await db
      .insert(projects)
      .values({
        name: repo.name,
        description: repo.description,
        techStack: repo.techStack,
        repoUrl: repo.repoUrl,
        repoBranch: repo.repoBranch,
        createdAt: repo.firstCommitAt,
        updatedAt: repo.lastCommitAt,
      })
      .returning({id: projects.id});

    // 分配用户
    const rng = hashSeededRng(repo.name);
    const userIds = pickUsersForRepo(repo, usersByRole, rng);
    for (const uid of userIds) {
      await db
        .insert(userProjects)
        .values({userId: uid, projectId: proj!.id})
        .onConflictDoNothing();
    }
    insertedProjects++;
  }
  console.log(`  + inserted: ${insertedProjects}`);
  console.log(`  ~ skipped (existing): ${skippedProjects}`);

  // ── 统计 ──────────────────────────────────────────────
  const totalProjects = await db.select({id: projects.id}).from(projects);
  const totalUsers = await db.select({id: users.id}).from(users);
  const totalLinks = await db.select({id: userProjects.id}).from(userProjects);
  console.log("\nFinal DB state:");
  console.log(`  projects: ${totalProjects.length}`);
  console.log(`  users: ${totalUsers.length}`);
  console.log(`  user_projects: ${totalLinks.length}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("FATAL:", err);
    process.exit(1);
  });
