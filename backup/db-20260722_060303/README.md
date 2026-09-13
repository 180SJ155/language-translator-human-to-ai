# wit-app 本地数据库备份

备份时间：2026-07-22 06:03
来源：wit-postgres-dev 容器（pgvector/pgvector:pg16）
大小：约 2.6 MB（未压缩）/ 0.7 MB（zip）

## 数据概况

| 项目 | 数量 |
|---|---|
| 用户 | 1（admin） |
| 项目 | 31 |
| Skills | 10（全部 builtin，已铺好 prompt + 参数 schema） |
| Agents | 9（4 原有 builtin/custom + 5 新增 builtin） |
| Project ↔ Agent 挂载 | 12 |
| Chat sessions | 46 |
| AI usage events | 24（已补全 agent_id + skill_name） |

## 包含什么

| 文件 | 作用 |
|---|---|
| `wit_app.sql` | 完整数据库导出：schema + data + pgvector 扩展 + 索引 |
| `drizzle/` | Drizzle 迁移脚本（30 个 SQL + meta/_journal.json），存档用 |
| `drizzle.config.ts` | Drizzle Kit 配置 |
| `package.json` | 依赖清单参考 |
| `env.local.template` | `.env.local` 原始副本（**含真实密钥**，注意保管） |
| `restore.ps1` | 新机器一键还原脚本 |
| `seed-agents-skills.sql` | 可重跑的 Skill/Agent 种子脚本（含 10 skill + 5 agent + 项目挂载 + 使用记录反填） |
| `seed-agents-skills-fix.sql` | 旧 agent 的 skill_ids 字符串→UUID 修复脚本 |

## 还原到新机器

### 前置条件

- Windows 10/11 + PowerShell 7（`pwsh`）
- Docker Desktop 已安装并启动
- Node.js 20+ 和 pnpm 已安装
- wit-app 的代码（git clone 或 zip 包）

### 步骤

1. **拷贝整个 `db-YYYYMMDD_HHMMSS` 目录到新机器**

2. **还原数据库**（在本目录下打开 PowerShell）：
   ```powershell
   pwsh -File ./restore.ps1
   ```
   会自动：拉 pgvector/pg16 容器、起 Redis 容器、导入 SQL、完成。

3. **准备 .env.local**：
   ```powershell
   # 假设 wit-app 代码在 D:\code\wit-app
   Copy-Item ./env.local.template  D:\code\wit-app\wit-app\.env.local
   ```
   按需修改 API key（DeepSeek / DashScope / RYC / 企业微信等）。

4. **装依赖并启动**：
   ```powershell
   cd D:\code\wit-app\wit-app
   pnpm install
   pnpm dev:all   # 同时跑 Next.js + BullMQ worker
   ```

5. **访问** http://localhost:3000，用 `admin / admin123` 登录。

## 关于两个 seed SQL

`wit_app.sql` 已经包含全部数据（10 skill + 9 agent），**不需要再跑 seed SQL**。

这两个文件保留是为了：
- 后续如果数据库被误清/迁移到新环境只想恢复结构，可以先跑 `drizzle-kit migrate` 建表，再跑 seed SQL 铺底数据
- 文档化"这些数据是怎么设计的"，方便后续扩展

## 不需要 drizzle migrate

`wit_app.sql` 已经包含全部表结构，**不需要再跑 `drizzle-kit migrate`**。`drizzle/` 目录只是存档。

## 如果端口被占

修改 `restore.ps1` 顶部的 `$DB_PORT` / `$REDIS_PORT`，同时同步改 `.env.local` 里的 `DATABASE_URL`。

## 安全注意

`env.local.template` 包含真实的 API key 和企业微信密钥。不要提交到 git，不要发到公共渠道。迁移完成后建议从原机器删除备份或加密保存。

## 复用率体现（看一眼就懂）

```
Skills → 多 agent 共享
  code-reviewer                → 4 个 agent（全栈/测试/源码问答/前端专家）
  frontend-component-generator → 3 个 agent
  knowledge-search             → 3 个 agent
  acceptance-criteria-extractor → 2 个 agent
  git-pr-helper                → 2 个 agent
  meeting-summarizer           → 2 个 agent
  requirement-clarifier        → 2 个 agent
  prototype-builder            → 1 个 agent
  spec-decomposer              → 1 个 agent
  test-case-writer             → 1 个 agent

Agents → 多项目挂载（project_agents）
  全栈开发助手 → 3 个项目
  需求分析师   → 3 个项目
  原型设计师   → 2 个项目
  技术调研员   → 2 个项目
  测试工程师   → 2 个项目
```
