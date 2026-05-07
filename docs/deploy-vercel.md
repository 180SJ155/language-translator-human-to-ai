# wit-app 公网部署说明（Vercel + Supabase）

适用于：**对外开放的 SaaS 场景**，仓库分析功能仅支持公开 GitHub 仓库。

---

## 架构

```
用户浏览器
    └── Vercel（Next.js 托管，自动 CI/CD）
            ├── Supabase PostgreSQL（业务数据库）
            ├── Supabase Storage（附件文件存储）
            ├── DeepSeek API（AI 文本分析）
            └── DashScope API（图片识别）
```

---

## 前置条件

| 服务              | 用途                 | 官网                   |
| ----------------- | -------------------- | ---------------------- |
| Vercel 账号       | 托管 Next.js 应用    | vercel.com             |
| Supabase 项目     | PostgreSQL + Storage | supabase.com           |
| DeepSeek API Key  | AI 分析              | platform.deepseek.com  |
| DashScope API Key | 图片识别             | dashscope.aliyuncs.com |

---

## 部署步骤

### 1. Supabase 准备

1. 创建 Supabase 项目
2. 在 `SQL Editor` 执行数据库迁移（`drizzle/` 目录下所有 `.sql` 文件，按序号顺序执行）
3. 在 `Storage` 创建 bucket，名称：`attachments`，设为 Private
4. 记录以下信息备用：
   - `Project URL`（即 `NEXT_PUBLIC_SUPABASE_URL`）
   - `anon key`（即 `NEXT_PUBLIC_SUPABASE_ANON_KEY`）
   - `service_role key`（即 `SUPABASE_SERVICE_ROLE_KEY`）
   - `Database URL`（即 `DATABASE_URL`，在 Settings → Database 中）

### 2. 初始化管理员账号

在本地执行种子脚本（需要已配置 `.env.local`）：

```bash
cd wit-app
npx tsx src/lib/db/seed.ts
```

默认账号：`admin / admin123`，首次登录后请立即修改密码。

### 3. 部署到 Vercel

```bash
# 安装 Vercel CLI
npm i -g vercel

# 在 wit-app 目录下执行
cd wit-app
vercel --prod
```

或在 Vercel Dashboard 直接关联 GitHub 仓库，推送 `main` 分支自动触发部署。

### 4. 配置环境变量

在 Vercel Dashboard → Project → Settings → Environment Variables 中添加：

```
# 数据库（使用 Supabase 的 Transaction Pooler 地址，支持 Serverless）
DATABASE_URL=postgresql://postgres.[ref]:[password]@aws-0-[region].pooler.supabase.com:6543/postgres
DATABASE_SERVERLESS=true

# NextAuth
NEXTAUTH_URL=https://your-app.vercel.app
NEXTAUTH_SECRET=<openssl rand -hex 32 生成>

# DeepSeek
DEEPSEEK_API_KEY=sk-xxxxx

# DashScope
DASHSCOPE_API_KEY=sk-xxxxx

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJxxxxx
SUPABASE_SERVICE_ROLE_KEY=eyJxxxxx
```

### 5. 验证

访问 `https://your-app.vercel.app`，使用 `admin / admin123` 登录。

---

## 注意事项

- **私有仓库不可用**：Vercel 部署在公网云环境，无法访问公司内网 GitLab
- **Supabase 免费层限制**：500MB 数据库、1GB 文件存储，超出需付费
- `DATABASE_SERVERLESS=true` 必须设置，否则 Vercel Serverless 函数会耗尽数据库连接

---

## 更新部署

代码修改后：

```bash
# 关联 GitHub 时，push 到 main 分支自动部署
git push origin main

# 手动部署
cd wit-app
vercel --prod
```

数据库有新迁移时，在 Supabase SQL Editor 手动执行 `drizzle/` 下新增的 `.sql` 文件。
