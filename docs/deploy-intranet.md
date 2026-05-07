# wit-app 内网部署说明（Docker + 内网 Linux 服务器）

适用于：**公司内网使用**，支持访问私有 GitLab 仓库进行项目分析。

---

## 架构

```
公司内网服务器（Linux / aarch64）
├── Docker
│   ├── wit-postgres 容器（PostgreSQL 16，业务数据）
│   ├── wit-migrate  容器（一次性，执行数据库迁移）
│   ├── wit-seed     容器（一次性，注入初始角色和管理员账号）
│   └── wit-app      容器（Next.js 应用，端口 3000）
└── Volume
    ├── postgres_data（数据库持久化）
    └── repo_cache（Git 克隆缓存，/tmp/wit-repos）

附件文件存储：继续使用 Supabase Storage（云端）
AI 接口：DeepSeek API、DashScope API（需要服务器能访问外网）
```

---

## 前置条件

- 服务器已安装 Docker（`docker --version` 可用）
- 服务器已安装 Docker Compose（`docker compose version` 可用）
- 本机已安装 PowerShell（用于运行打包脚本）
- 本机能通过 SSH 连接服务器

---

## 首次部署

### Step 1：本地打包

在开发机 PowerShell 中执行：

```powershell
cd d:\Work\tisson\language-translator-human-to-ai
.\scripts\build-package.ps1
```

产出：`wit-app-<时间戳>.zip`（约 0.3~1 MB）

### Step 2：上传到服务器

```powershell
scp wit-app-<时间戳>.zip zili@172.16.24.54:/home/zili/
# 同时上传部署脚本（首次需要）
scp scripts\deploy.sh zili@172.16.24.54:/home/zili/
```

### Step 3：服务器上配置环境变量

SSH 登录服务器后：

```bash
# 解压（首次，手动操作）
unzip wit-app-<时间戳>.zip -d /tmp/wit-extract
rsync -a /tmp/wit-extract/*/ /home/zili/wit-app/
rm -rf /tmp/wit-extract

# 创建环境变量文件
cp /home/zili/wit-app/.env.production.example /home/zili/wit-app/.env.production
nano /home/zili/wit-app/.env.production
```

按以下说明填写 `.env.production`：

```bash
# ── 数据库（固定格式，只需修改密码）──────────────────────
DATABASE_URL=postgresql://wit_user:【自定义强密码】@postgres:5432/wit_app
POSTGRES_PASSWORD=【与上面相同的密码】

# ── NextAuth ──────────────────────────────────────────────
NEXTAUTH_URL=http://172.16.24.54:3000
NEXTAUTH_SECRET=【执行 openssl rand -hex 32 获取】

# ── AI 接口 ───────────────────────────────────────────────
DEEPSEEK_API_KEY=【沿用现有值】
DASHSCOPE_API_KEY=【沿用现有值】

# ── Supabase Storage（附件上传）──────────────────────────
NEXT_PUBLIC_SUPABASE_URL=【沿用现有值】
NEXT_PUBLIC_SUPABASE_ANON_KEY=【沿用现有值】
SUPABASE_SERVICE_ROLE_KEY=【沿用现有值】

# ── Git 凭据加密密钥（私有 GitLab Token 加密用）─────────
GIT_CREDENTIAL_SECRET=【执行 openssl rand -hex 32 获取】
```

生成密钥命令：

```bash
openssl rand -hex 32
```

### Step 4：启动服务

```bash
cd /home/zili/wit-app
docker compose --env-file .env.production up -d --build
```

首次构建约需 **5~10 分钟**（需要拉取 node:22-alpine 镜像并安装依赖）。

### Step 5：验证

```bash
# 查看所有容器状态
docker compose --env-file /home/zili/wit-app/.env.production ps

# 查看迁移日志（应显示建表成功）
docker logs wit-migrate

# 查看种子日志（应显示 admin 账号创建成功）
docker logs wit-seed

# 查看应用日志
docker compose --env-file /home/zili/wit-app/.env.production logs -f app
```

浏览器访问 `http://172.16.24.54:3000`，使用 `admin / admin123` 登录。

---

## 后续更新部署

每次代码更新后，执行以下流程：

### 开发机（Windows）

```powershell
# 1. 打包
cd d:\Work\tisson\language-translator-human-to-ai
.\scripts\build-package.ps1

# 2. 上传
scp wit-app-<时间戳>.zip zili@172.16.24.54:/home/zili/
```

### 服务器

```bash
# 3. 一键部署（备份 → 解压 → 重启）
bash /home/zili/deploy.sh wit-app-<时间戳>.zip
```

---

## 常用运维命令

```bash
# 查看所有容器状态
docker ps

# 查看应用实时日志
docker compose -f /home/zili/wit-app/docker-compose.yml logs -f app

# 重启应用（不重新构建镜像）
docker restart wit-app

# 停止所有服务
cd /home/zili/wit-app
docker compose --env-file .env.production down

# 查看磁盘占用
docker system df

# 清理无用镜像（释放空间）
docker image prune -f
```

---

## 数据库备份与恢复

```bash
# 备份数据库
docker exec wit-postgres pg_dump -U wit_user wit_app > /home/zili/backup-$(date +%Y%m%d).sql

# 恢复数据库
docker exec -i wit-postgres psql -U wit_user wit_app < /home/zili/backup-20260507.sql
```

---

## 故障排查

| 现象                    | 排查命令                       | 可能原因            |
| ----------------------- | ------------------------------ | ------------------- |
| 页面无法访问            | `docker ps`                    | wit-app 容器未运行  |
| 登录提示 User not found | `docker logs wit-seed`         | seed 未成功执行     |
| 数据库连接失败          | `docker logs wit-postgres`     | 密码配置不一致      |
| 构建失败 DNS 报错       | 检查 `/etc/docker/daemon.json` | Docker DNS 配置问题 |
| apk 安装失败            | 查看 Dockerfile                | 镜像源未换阿里云    |

---

## 注意事项

- **`.env.production` 不要上传到 Git**（已在 `.gitignore` 中排除）
- **`.env.production` 不参与备份**（deploy.sh 中已排除），服务器上妥善保管
- 每次 `docker compose up --build` 都会重建镜像，seed 容器会再次运行，但 seed 脚本内有幂等判断（账号已存在则跳过），不会重复创建
- 备份目录 `/home/zili/wit-app-backups/` 默认保留最近 5 个版本
