# ============================================================
# wit-app 数据库还原脚本（新机器 / 新环境）
#
# 用法：
#   1) 确保已安装 Docker Desktop 并启动
#   2) 在本目录下执行：  pwsh -File ./restore.ps1
#
# 会做：
#   - 启动 pgvector/pg16 容器（wit-postgres-dev，5432）
#   - 等待数据库就绪
#   - 导入 wit_app.sql（schema + data + pgvector 扩展）
#   - 顺便启动 Redis 容器（wit-redis-dev，6379）
# ============================================================

$PG_CONTAINER = "wit-postgres-dev"
$REDIS_CONTAINER = "wit-redis-dev"
$DB_NAME      = "wit_app"
$DB_USER      = "wit_user"
$DB_PASSWORD  = "Tisson@2026"
$DB_PORT      = 5432
$REDIS_PORT   = 6379

$SCRIPT_DIR = Split-Path -Parent $MyInvocation.MyCommand.Path
$SQL_FILE   = Join-Path $SCRIPT_DIR "wit_app.sql"

if (-not (Test-Path $SQL_FILE)) {
    Write-Host "  ❌ 找不到 $SQL_FILE" -ForegroundColor Red
    exit 1
}

# ── Step 1：检查 Docker ─────────────────────────────────────
Write-Host "[1/5] 检查 Docker..."
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "  ❌ Docker 未运行，请先启动 Docker Desktop" -ForegroundColor Red
    exit 1
}
Write-Host "      Docker 运行中 ✓"

# ── Step 2：启动 PostgreSQL 容器 ───────────────────────────
Write-Host "[2/5] 启动 PostgreSQL 容器..."
$existing = docker inspect --format "{{.State.Status}}" $PG_CONTAINER 2>$null
if ($LASTEXITCODE -ne 0) {
    docker run -d `
        --name $PG_CONTAINER `
        -e POSTGRES_DB=$DB_NAME `
        -e POSTGRES_USER=$DB_USER `
        -e POSTGRES_PASSWORD=$DB_PASSWORD `
        -p "${DB_PORT}:5432" `
        pgvector/pgvector:pg16 *> $null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  ❌ 容器创建失败，检查 5432 端口是否被占用" -ForegroundColor Red
        exit 1
    }
} elseif ($existing -ne "running") {
    docker start $PG_CONTAINER *> $null
}

# 等待就绪
Write-Host "      等待数据库就绪..."
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    $check = docker exec $PG_CONTAINER pg_isready -U $DB_USER -d $DB_NAME 2>&1
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 2
}
if (-not $ready) {
    Write-Host "  ❌ 数据库启动超时" -ForegroundColor Red
    exit 1
}
Write-Host "      PostgreSQL 就绪 ✓"

# ── Step 3：导入 SQL ────────────────────────────────────────
Write-Host "[3/5] 导入 wit_app.sql（这一步可能需要几十秒）..."
# 先把 SQL 文件复制到容器内，避免 PowerShell 管道编码坑
docker cp $SQL_FILE "${PG_CONTAINER}:/tmp/restore.sql"
docker exec $PG_CONTAINER psql -U $DB_USER -d $DB_NAME -f /tmp/restore.sql *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "  ⚠️  psql 导入返回非零退出码，请手动检查：" -ForegroundColor Yellow
    Write-Host "     docker exec $PG_CONTAINER psql -U $DB_USER -d $DB_NAME -f /tmp/restore.sql"
} else {
    Write-Host "      导入完成 ✓"
}
docker exec $PG_CONTAINER rm /tmp/restore.sql *> $null

# ── Step 4：启动 Redis 容器 ────────────────────────────────
Write-Host "[4/5] 启动 Redis 容器..."
$redisExisting = docker inspect --format "{{.State.Status}}" $REDIS_CONTAINER 2>$null
if ($LASTEXITCODE -ne 0) {
    docker run -d --name $REDIS_CONTAINER -p "${REDIS_PORT}:6379" redis:7-alpine *> $null
} elseif ($redisExisting -ne "running") {
    docker start $REDIS_CONTAINER *> $null
}
Write-Host "      Redis 就绪 ✓"

# ── Step 5：完成 ────────────────────────────────────────────
Write-Host ""
Write-Host "[5/5] 还原完成！" -ForegroundColor Green
Write-Host ""
Write-Host "=============================="
Write-Host "  数据库：localhost:$DB_PORT"
Write-Host "  用户名：$DB_USER"
Write-Host "  数据库：$DB_NAME"
Write-Host "  Redis：  localhost:$REDIS_PORT"
Write-Host "=============================="
Write-Host ""
Write-Host "  下一步："
Write-Host "    1. 把 env.local.template 复制为 wit-app/.env.local"
Write-Host "    2. 在 wit-app 目录执行：pnpm install"
Write-Host "    3. 启动应用：pnpm dev:all"
Write-Host ""
