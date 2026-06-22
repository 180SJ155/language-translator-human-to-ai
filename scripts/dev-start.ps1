# ============================================================
# wit-app 本地开发环境启动脚本
# 用法（在项目根目录或 wit-app 目录下均可）：
#   .\scripts\dev-start.ps1
# 或通过 pnpm 快捷命令（在 wit-app 目录）：
#   pnpm db:start
#
# 功能：
#   1. 启动本地 PostgreSQL 容器（wit-postgres-dev，5432 端口）
#   2. 首次运行时自动执行 drizzle-kit migrate + seed
#   3. 提示执行 pnpm dev 启动 Next.js 开发服务器
# ============================================================

# ── 配置 ─────────────────────────────────────────────────────
$CONTAINER   = "wit-postgres-dev"
$DB_NAME     = "wit_app"
$DB_USER     = "wit_user"
$DB_PASSWORD = "Tisson@2026"
$DB_PORT     = 5432

$SCRIPT_DIR = Split-Path -Parent $MyInvocation.MyCommand.Path
$ROOT       = Split-Path -Parent $SCRIPT_DIR
$APP_DIR    = Join-Path $ROOT "wit-app"

Write-Host ""
Write-Host "=============================="
Write-Host "  wit-app 本地开发环境启动"
Write-Host "=============================="
Write-Host ""

# ── Step 1：检查 Docker 是否运行 ─────────────────────────────
Write-Host "[1/4] 检查 Docker 状态..."
$dockerInfo = docker info 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "  ❌ Docker 未运行，请先启动 Docker Desktop，再重新执行此脚本。"
    Write-Host ""
    exit 1
}
Write-Host "      Docker 运行中 ✓"

# ── Step 2：启动 postgres 容器 ───────────────────────────────
Write-Host "[2/4] 检查 PostgreSQL 容器..."
$status = docker inspect --format "{{.State.Status}}" $CONTAINER 2>$null
if ($LASTEXITCODE -ne 0) {
    # 容器不存在，创建并启动
    Write-Host "      首次启动，创建容器..."
    docker run -d `
        --name $CONTAINER `
        -e POSTGRES_DB=$DB_NAME `
        -e POSTGRES_USER=$DB_USER `
        -e POSTGRES_PASSWORD=$DB_PASSWORD `
        -p "${DB_PORT}:5432" `
        pgvector/pgvector:pg16 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host ""
        Write-Host "  ❌ 容器创建失败，请检查 Docker 是否正常、5432 端口是否被占用。"
        Write-Host ""
        exit 1
    }
    Write-Host "      容器已创建 ✓"
    # 等待 postgres 就绪
    Write-Host "      等待数据库就绪..."
    $ready = $false
    for ($i = 0; $i -lt 20; $i++) {
        $check = docker exec $CONTAINER pg_isready -U $DB_USER -d $DB_NAME 2>&1
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) {
        Write-Host ""
        Write-Host "  ❌ 数据库启动超时，请运行 docker logs $CONTAINER 排查。"
        Write-Host ""
        exit 1
    }
    Write-Host "      数据库就绪 ✓"

    # ── Step 3（首次）：migrate + seed ───────────────────────
    Write-Host "[3/4] 首次初始化：执行 migrate + seed..."
    Push-Location $APP_DIR

    Write-Host "      运行 drizzle-kit migrate..."
    pnpm exec drizzle-kit migrate
    if ($LASTEXITCODE -ne 0) {
        Pop-Location
        Write-Host ""
        Write-Host "  ❌ migrate 失败，请检查 .env.local 中的 DATABASE_URL 是否正确。"
        Write-Host ""
        exit 1
    }

    Write-Host "      运行 seed..."
    pnpm exec tsx src/lib/db/seed.ts
    if ($LASTEXITCODE -ne 0) {
        Pop-Location
        Write-Host "  ⚠️  seed 执行失败（可忽略，若初始数据已存在不影响使用）"
    }
    Pop-Location
    Write-Host "      初始化完成 ✓"
} elseif ($status -eq "exited" -or $status -eq "stopped") {
    # 容器已存在但未运行，直接启动
    Write-Host "      容器已存在但未运行，正在启动..."
    docker start $CONTAINER | Out-Null
    # 等待就绪
    $ready = $false
    for ($i = 0; $i -lt 20; $i++) {
        $check = docker exec $CONTAINER pg_isready -U $DB_USER -d $DB_NAME 2>&1
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) {
        Write-Host "  ❌ 数据库启动超时，请运行 docker logs $CONTAINER 排查。"
        exit 1
    }
    Write-Host "      PostgreSQL 已启动 ✓"
    Write-Host "[3/4] 数据已存在，跳过 migrate + seed ✓"
} else {
    Write-Host "      PostgreSQL 已在运行 ✓"
    Write-Host "[3/4] 数据已存在，跳过 migrate + seed ✓"
}

# ── Step 4：提示启动开发服务器 ────────────────────────────────
Write-Host ""
Write-Host "[4/4] 准备就绪！"
Write-Host ""
Write-Host "=============================="
Write-Host "  数据库：localhost:$DB_PORT"
Write-Host "  用户名：$DB_USER"
Write-Host "  数据库：$DB_NAME"
Write-Host "=============================="
Write-Host ""
Write-Host "  现在在 wit-app 目录执行：pnpm dev"
Write-Host "  访问地址：http://localhost:3000"
Write-Host "  默认账号：admin / admin123"
Write-Host ""
