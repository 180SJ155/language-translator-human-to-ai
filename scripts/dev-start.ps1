# ============================================================
# wit-app 本地开发环境启动脚本
# 用法（在项目根目录或 wit-app 目录下均可）：
#   .\scripts\dev-start.ps1
# 或通过 pnpm 快捷命令（在 wit-app 目录）：
#   pnpm db:start
#
# 功能：
#   1. 启动本地 PostgreSQL 容器（wit-postgres-dev，5432 端口）
#   2. 启动本地 Redis 容器（wit-redis-dev，6379 端口）
#      - 若检测到 6379 已有可用 Redis（如 redis-stack），自动复用
#   3. 首次运行时自动执行 drizzle-kit migrate + seed
#   4. 提示执行 pnpm dev 启动 Next.js 开发服务器
# ============================================================

# ── 配置 ─────────────────────────────────────────────────────
$PG_CONTAINER = "wit-postgres-dev"
$DB_NAME      = "wit_app"
$DB_USER      = "wit_user"
$DB_PASSWORD  = "Tisson@2026"
$DB_PORT      = 5432

$REDIS_CONTAINER = "wit-redis-dev"
$REDIS_PORT      = 6379
$REDIS_IMAGE     = "redis:7-alpine"

$SCRIPT_DIR = Split-Path -Parent $MyInvocation.MyCommand.Path
$ROOT       = Split-Path -Parent $SCRIPT_DIR
$APP_DIR    = Join-Path $ROOT "wit-app"

# ── 辅助函数：TCP 握手 + PING 探测 Redis 是否可用 ──────────
# 不依赖 redis-cli，避免本机没装时误判。
function Test-RedisAlive {
    param([int]$Port, [int]$TimeoutMs = 1500)
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $ok = $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false) | Out-Null
        if (-not $iar.IsCompleted) { $client.Close(); return $false }
        $client.EndConnect($iar)
        $stream = $client.GetStream()
        $stream.WriteTimeout = $TimeoutMs
        $stream.ReadTimeout = $TimeoutMs
        $cmd = [System.Text.Encoding]::ASCII.GetBytes("PING`r`n")
        $stream.Write($cmd, 0, $cmd.Length)
        $buf = New-Object byte[] 64
        $n = $stream.Read($buf, 0, $buf.Length)
        $resp = [System.Text.Encoding]::ASCII.GetString($buf, 0, $n)
        $client.Close()
        return $resp -match "PONG"
    } catch {
        return $false
    }
}

Write-Host ""
Write-Host "=============================="
Write-Host "  wit-app 本地开发环境启动"
Write-Host "=============================="
Write-Host ""

# ── Step 1：检查 Docker 是否运行 ─────────────────────────────
Write-Host "[1/5] 检查 Docker 状态..."
$dockerInfo = docker info 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "  ❌ Docker 未运行，请先启动 Docker Desktop，再重新执行此脚本。"
    Write-Host ""
    exit 1
}
Write-Host "      Docker 运行中 ✓"

# ── Step 2：启动 PostgreSQL 容器 ─────────────────────────────
Write-Host "[2/5] 检查 PostgreSQL 容器..."
$pgStatus = docker inspect --format "{{.State.Status}}" $PG_CONTAINER 2>$null
$needInit = $false
if ($LASTEXITCODE -ne 0) {
    # 容器不存在，创建并启动
    Write-Host "      首次启动，创建容器..."
    docker run -d `
        --name $PG_CONTAINER `
        -e POSTGRES_DB=$DB_NAME `
        -e POSTGRES_USER=$DB_USER `
        -e POSTGRES_PASSWORD=$DB_PASSWORD `
        -p "${DB_PORT}:5432" `
        pgvector/pgvector:pg16 | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host ""
        Write-Host "  ❌ 容器创建失败，请检查 Docker 是否正常、${DB_PORT} 端口是否被占用。"
        Write-Host ""
        exit 1
    }
    Write-Host "      容器已创建 ✓"
    # 等待 postgres 就绪
    Write-Host "      等待数据库就绪..."
    $ready = $false
    for ($i = 0; $i -lt 20; $i++) {
        $check = docker exec $PG_CONTAINER pg_isready -U $DB_USER -d $DB_NAME 2>&1
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) {
        Write-Host ""
        Write-Host "  ❌ 数据库启动超时，请运行 docker logs $PG_CONTAINER 排查。"
        Write-Host ""
        exit 1
    }
    Write-Host "      数据库就绪 ✓"
    $needInit = $true
} elseif ($pgStatus -eq "exited" -or $pgStatus -eq "stopped") {
    # 容器已存在但未运行，直接启动
    Write-Host "      容器已存在但未运行，正在启动..."
    docker start $PG_CONTAINER | Out-Null
    # 等待就绪
    $ready = $false
    for ($i = 0; $i -lt 20; $i++) {
        $check = docker exec $PG_CONTAINER pg_isready -U $DB_USER -d $DB_NAME 2>&1
        if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        Start-Sleep -Seconds 2
    }
    if (-not $ready) {
        Write-Host "  ❌ 数据库启动超时，请运行 docker logs $PG_CONTAINER 排查。"
        exit 1
    }
    Write-Host "      PostgreSQL 已启动 ✓"
} else {
    Write-Host "      PostgreSQL 已在运行 ✓"
}

# ── Step 3：启动 Redis 容器 ──────────────────────────────────
Write-Host "[3/5] 检查 Redis 容器..."
$redisSource = ""  # 记录最终使用的 Redis 来源，用于最后输出
$redisStatus = docker inspect --format "{{.State.Status}}" $REDIS_CONTAINER 2>$null
if ($LASTEXITCODE -ne 0) {
    # wit-redis-dev 不存在。先探测 6379 是否已有别的 Redis（如 redis-stack）
    if (Test-RedisAlive -Port $REDIS_PORT) {
        Write-Host "      检测到本机 ${REDIS_PORT} 已有可用 Redis，复用现有实例，跳过容器创建 ✓"
        $redisSource = "外部 Redis (localhost:${REDIS_PORT})"
    } else {
        # 没有外部 Redis，创建 wit-redis-dev
        Write-Host "      首次启动，创建容器..."
        docker run -d `
            --name $REDIS_CONTAINER `
            -p "${REDIS_PORT}:6379" `
            $REDIS_IMAGE | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Host ""
            Write-Host "  ❌ Redis 容器创建失败，且本机 ${REDIS_PORT} 无可用 Redis。"
            Write-Host "  请检查端口占用：netstat -ano | findstr ${REDIS_PORT}"
            Write-Host ""
            exit 1
        }
        Write-Host "      容器已创建 ✓"
        # 等待 redis 就绪
        Write-Host "      等待 Redis 就绪..."
        $ready = $false
        for ($i = 0; $i -lt 10; $i++) {
            if (Test-RedisAlive -Port $REDIS_PORT) { $ready = $true; break }
            Start-Sleep -Seconds 1
        }
        if (-not $ready) {
            Write-Host "  ⚠️  Redis 启动超时，请运行 docker logs $REDIS_CONTAINER 排查。"
        } else {
            Write-Host "      Redis 就绪 ✓"
            $redisSource = "wit-redis-dev (localhost:${REDIS_PORT})"
        }
    }
} elseif ($redisStatus -eq "exited" -or $redisStatus -eq "stopped") {
    # 容器已存在但未运行，直接启动
    Write-Host "      容器已存在但未运行，正在启动..."
    docker start $REDIS_CONTAINER | Out-Null
    # 等待就绪
    $ready = $false
    for ($i = 0; $i -lt 10; $i++) {
        if (Test-RedisAlive -Port $REDIS_PORT) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) {
        Write-Host "  ⚠️  Redis 启动超时，请运行 docker logs $REDIS_CONTAINER 排查。"
    } else {
        Write-Host "      Redis 已启动 ✓"
        $redisSource = "wit-redis-dev (localhost:${REDIS_PORT})"
    }
} else {
    Write-Host "      Redis 已在运行 ✓"
    $redisSource = "wit-redis-dev (localhost:${REDIS_PORT})"
}

# ── Step 4：首次初始化（migrate + seed）─────────────────────
# 重置退出码，避免前面 docker inspect 探测不存在容器时残留的非零退出码影响调用方
$LASTEXITCODE = 0
if ($needInit) {
    Write-Host "[4/5] 首次初始化：执行 migrate + seed..."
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
        Write-Host ""
        Write-Host "  ⚠️  seed 执行失败（可忽略，若初始数据已存在不影响使用）"
    }
    Pop-Location
    Write-Host "      初始化完成 ✓"
} else {
    Write-Host "[4/5] 跳过 migrate + seed（容器已存在）✓"
}

# ── Step 5：提示启动开发服务器 ────────────────────────────────
Write-Host ""
Write-Host "[5/5] 准备就绪！"
Write-Host ""
Write-Host "=============================="
Write-Host "  数据库：localhost:$DB_PORT"
Write-Host "  用户名：$DB_USER"
Write-Host "  数据库：$DB_NAME"
Write-Host "  Redis：  $redisSource"
Write-Host "=============================="
Write-Host ""
Write-Host "  现在在 wit-app 目录执行：pnpm dev"
Write-Host "  访问地址：http://localhost:3000"
Write-Host "  默认账号：admin / admin123"
Write-Host ""

exit 0
