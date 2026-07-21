# wit-app 本地数据库备份

备份时间：2026-07-22 04:02
来源：wit-postgres-dev 容器（pgvector/pgvector:pg16）
大小：约 2.6 MB（未压缩）

## 包含什么

| 文件 | 作用 |
|---|---|
| `wit_app.sql` | 完整数据库导出：schema + data + pgvector 扩展 + 索引 |
| `drizzle/` | Drizzle 迁移脚本（30 个 SQL + meta/_journal.json），用于 `drizzle-kit migrate` |
| `drizzle.config.ts` | Drizzle Kit 配置 |
| `package.json` | 依赖清单（应用本身从 git 拉，这里只是参考） |
| `env.local.template` | `.env.local` 的原始副本（**含真实密钥**，注意保管） |
| `restore.ps1` | 新机器一键还原脚本 |

## 还原到新机器

### 前置条件

- Windows 10/11 + PowerShell 7（`pwsh`）
- Docker Desktop 已安装并启动
- Node.js 20+ 和 pnpm 已安装
- wit-app 的代码（git clone 或 zip 包）

### 步骤

1. **拷贝整个 `db-20260722_040218` 目录到新机器**

2. **还原数据库**（在本目录下打开 PowerShell）：
   ```powershell
   pwsh -File ./restore.ps1
   ```
   会自动启动 pgvector 容器 + Redis 容器，导入数据。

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

## 不需要 drizzle migrate

`wit_app.sql` 已经包含全部表结构，**不需要再跑 `drizzle-kit migrate`**。`drizzle/` 目录只是存档，便于以后加新迁移时参考。

## 如果只想还原 schema（不要数据）

```powershell
# 在 restore.ps1 导入前，先在 SQL 文件里删除所有 COPY ... 到 \. 的块
# 或者用 pg_dump --schema-only 重新导出
```

## 如果端口被占

修改 `restore.ps1` 顶部的 `$DB_PORT` / `$REDIS_PORT`，同时同步改 `.env.local` 里的 `DATABASE_URL`。

## 安全注意

`env.local.template` 包含真实的 API key 和企业微信密钥。不要提交到 git，不要发到公共渠道。迁移完成后建议在原机器删除这个备份目录或加密保存。
