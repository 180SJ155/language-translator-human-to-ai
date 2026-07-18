# Scheduler 增强方案 v2：定时执行 + 自动拉取 + 线上联动 + 夜间工作流

> 创建时间：2026-06-08
> 状态：实施中

## 确认的决策

- 定时执行：`pnpm run serve`（调试）+ pm2（正式夜间）
- 项目克隆：自动 clone，本地 git 认证已配置
- 线上任务获取：**方案 B — HTTP API**（不直连线上数据库）
- 批量通知：全部完成后发一条汇总
- Apifox：通过 MCP Server 集成，Developer Agent 按需查询

---

## 1. 定时执行

当前 cron 已实现（`scheduler/src/index.ts` 的 serve 模式）。

**启动方式：**
- 调试：`pnpm run serve`（前台，Ctrl+C 停止）
- 正式：`pm2 start ecosystem.config.cjs`（后台守护，自动重启）

**配置：**
```env
POLL_CRON=*/10 * * * *    # 每 10 分钟检查新任务
MAX_CONCURRENT=1          # 串行执行，避免 API 限额冲突
```

**pm2 常用命令：**
```bash
pm2 start ecosystem.config.cjs   # 启动
pm2 logs wit-scheduler            # 查看日志
pm2 stop wit-scheduler            # 停止
pm2 restart wit-scheduler         # 重启
pm2 delete wit-scheduler          # 删除进程
```

---

## 2. 自动克隆缺失项目

执行流程：
1. `resolveProjectDir()` 推算本地目录路径
2. `ensureRepo()` 检测目录是否存在
   - 存在 → 直接进入下一步
   - 不存在 + 有 repoUrl → 自动 `git clone`
   - 不存在 + 无 repoUrl → 抛出错误
3. `checkoutNewBranch()` 创建工作分支

前提：本地 git credential 已配置（支持 GitLab 认证）。

---

## 3. HTTP API 获取线上任务（方案 B）

### 架构

```
┌─────────────────────────────────────┐     ┌──────────────────────────────┐
│  本地开发机                          │     │  线上 172.16.24.54           │
│                                     │     │                              │
│  Scheduler ──GET /api/scheduler/──→ │     │  WIT App (Next.js)           │
│             pending                 │     │    ├─ /api/scheduler/pending  │
│           ──POST /api/scheduler/──→ │     │    └─ /api/scheduler/complete│
│             complete                │     │                              │
│                                     │     │  PostgreSQL                  │
│  本地 PostgreSQL                    │     │    └─ requirements, outputs  │
│    └─ scheduler_jobs (状态追踪)     │     │                              │
│                                     │     └──────────────────────────────┘
│  Claude Code CLI                    │
│    └─ Developer/Planner/Reviewer    │
│                                     │
└─────────────────────────────────────┘
```

### WIT 端 API

**GET `/api/scheduler/pending`**

返回所有 `compiled` 状态、有 `cursorInstructions` 且未被标记为 `scheduler_dispatched` 的需求。

响应：
```json
{
  "requirements": [
    {
      "id": "fa6937d4-...",
      "title": "隐藏非必要按钮",
      "cursorInstructions": "...",
      "project": {
        "id": "...",
        "name": "水乡监控平台",
        "repoUrl": "http://sc.ztftx.cn/gitlab/NM/vsp/video-base/ruoyi-base-ui.git",
        "fileTree": "src/\n  views/\n  ..."
      }
    }
  ]
}
```

**POST `/api/scheduler/complete`**

Scheduler 执行完毕后回调，通知 WIT 更新需求状态。

请求体：
```json
{
  "requirementId": "fa6937d4-...",
  "status": "done",       // "done" | "failed"
  "branch": "wit/req-fa6937d4",
  "grade": "B",
  "summary": "审核摘要..."
}
```

### Scheduler 端

`db.ts` 中的 `getCompiledRequirements()` 改为 HTTP fetch：
```typescript
export async function getCompiledRequirements(): Promise<WitRequirement[]> {
  const resp = await fetch(`${config.wit.baseUrl}/api/scheduler/pending`);
  if (!resp.ok) throw new Error(`WIT API 错误: ${resp.status}`);
  const data = await resp.json();
  return data.requirements;
}
```

### .env 配置

```env
WIT_BASE_URL=http://172.16.24.54:3000
DATABASE_URL=postgresql://wit_user:xxx@localhost:5432/wit_app   # 本地，仅存 scheduler_jobs
```

---

## 4. 夜间工作流

### `run-tonight` 命令

```bash
pnpm run run-tonight
```

执行逻辑：
1. 拉取所有 pending 需求
2. 串行逐个执行，每个任务独立 try/catch
3. 全部跑完后发送微信批次汇总通知

### 批次汇总通知格式

```markdown
## WIT 夜间批量执行报告

**时间**: 2026-06-08 22:00 → 2026-06-09 06:30
**总计**: 8 个需求

### 成功 (5)
- [A] 隐藏非必要按钮 → `wit/req-fa6937d4`
- [B] 新增导出功能 → `wit/req-1a2b3c4d`

### 失败 (2)
- 重构用户模块 — Developer max turns
- 数据迁移脚本 — Reflection 循环耗尽 (最终 D)

### 需人工关注 (1)
- [C] 权限管理页面 → `wit/req-5e6f7890`（评级 C，建议审查）
```

### 难任务策略

| 难度指标 | 判定条件 | 处理方式 |
|---------|---------|---------|
| Reflection 循环耗尽 | 3 次 Developer + Reviewer 后仍为 D | 标记 failed，通知附带 issues |
| Developer max turns | 达到轮次上限退出 | 标记 failed，通知"任务过于复杂" |
| 中等难度 | 最终评级为 C | 标记 done，归入"需人工关注" |
| 规划风险高 | risks > 3 条 | 通知中标注"复杂需求" |

可配置：`PASS_GRADES=A,B,C`（临时放宽通过标准）

---

## 5. Apifox MCP 集成

让 Developer Agent 在实现时按需查询 Apifox 接口文档。

**配置方式**：在目标项目根目录创建 `.mcp.json`：

```json
{
  "mcpServers": {
    "apifox": {
      "command": "npx",
      "args": ["-y", "apifox-mcp-server@latest"],
      "env": {
        "APIFOX_ACCESS_TOKEN": "your-token",
        "APIFOX_PROJECT_ID": "your-project-id"
      }
    }
  }
}
```

**配合方式**：在 WIT 需求的 cursorInstruction 中提及相关接口路径（如"对接 `/api/workOrder/list`"），Developer Agent 通过 MCP 自动查询完整的请求参数和响应结构。

---

## 6. 数据库同步（线上 → 本地）

当 WIT 应用有 schema 变更（如新增 scheduler_jobs 表）时，需要在线上数据库执行迁移。

### 方法：直接执行 SQL 迁移文件

```bash
# 连接线上数据库并执行迁移
psql -h 172.16.24.54 -U wit_user -d wit_app -f wit-app/drizzle/0004_scheduler_jobs.sql
```

**命令解释：**
- `psql` — PostgreSQL 命令行客户端
- `-h 172.16.24.54` — 指定数据库服务器地址
- `-U wit_user` — 使用的数据库用户名
- `-d wit_app` — 连接的数据库名
- `-f xxx.sql` — 执行指定的 SQL 文件

### 或者在 Docker 环境中

如果线上 PostgreSQL 运行在 Docker 中：

```bash
# 先把 SQL 文件拷贝到服务器
scp wit-app/drizzle/0004_scheduler_jobs.sql user@172.16.24.54:/tmp/

# SSH 到服务器后执行
docker exec -i <postgres_container_name> psql -U wit_user -d wit_app < /tmp/0004_scheduler_jobs.sql
```

**命令解释：**
- `scp` — 安全拷贝文件到远程服务器
- `docker exec -i` — 在运行中的容器里执行命令，`-i` 表示保持标准输入开启
- `< /tmp/xxx.sql` — 将 SQL 文件内容作为 stdin 输入给 psql

### 验证迁移是否成功

```bash
# 连接后检查表是否存在
psql -h 172.16.24.54 -U wit_user -d wit_app -c "\dt scheduler_jobs"
```

- `-c "\dt scheduler_jobs"` — 执行单条命令，`\dt` 列出匹配的表

---

## 使用方式（最终效果）

```powershell
# 睡前
pnpm run task-list                # 确认 pending 列表
pnpm run run-tonight              # 一键串行执行所有

# 或使用 pm2 后台执行
pm2 start ecosystem.config.cjs
pm2 logs wit-scheduler

# 早上
# 1. 微信收到批量汇总：5成功 / 2失败 / 1需关注
# 2. git checkout wit/req-xxx 逐个验证成功的
# 3. 失败的看原因，决定手动修 or 拆分需求重试
```
