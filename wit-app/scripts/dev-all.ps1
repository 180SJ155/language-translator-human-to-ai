# ============================================================
# wit-app 一键启动：Next.js dev + BullMQ worker
#
# 解决"原型 / 需求分析一直 pending"的常见坑：
#   BullMQ 队列必须有独立 worker 进程才能消费，
#   只跑 pnpm dev 的话任务会永远卡在 pending。
#
# 用法（在 wit-app 目录）：
#   pnpm dev:all
# 或：
#   pwsh -File ./scripts/dev-all.ps1
#
# 前置条件：pnpm db:start 已把 PostgreSQL + Redis 拉起来了。
# 退出：两个进程都在同一个前台窗口，Ctrl+C 会一起停。
# ============================================================

$ErrorActionPreference = "Stop"
$APP_DIR = Split-Path -Parent $PSScriptRoot
Set-Location $APP_DIR

# 校验 Redis 端口可达（worker 起来后连不上会一直重试，但提前提示更友好）
function Test-RedisAlive {
    param([int]$Port = 6379, [int]$TimeoutMs = 1500)
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $iar = $client.BeginConnect("127.0.0.1", $Port, $null, $null)
        $null = $iar.AsyncWaitHandle.WaitOne($TimeoutMs, $false)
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

if (-not (Test-RedisAlive)) {
    Write-Host "⚠️  127.0.0.1:6379 上的 Redis 探测失败。" -ForegroundColor Yellow
    Write-Host "    worker 起来后会一直重试连接，原型 / 分析任务无法消费。" -ForegroundColor Yellow
    Write-Host "    请先执行：pnpm db:start" -ForegroundColor Yellow
    Write-Host ""
}

# 后台拉起 worker，把输出合并到当前窗口
Write-Host "==> 启动 worker (pnpm worker)..." -ForegroundColor Cyan
$worker = Start-Process -FilePath "pnpm" -ArgumentList "worker" -NoNewWindow -PassThru

# 给 worker 一点点时间，让它先把致命错误（环境变量缺失 / TS 编译失败）打出来
Start-Sleep -Seconds 2
if ($worker.HasExited) {
    Write-Host "❌ worker 进程启动后立刻退出，请检查上面的错误输出。" -ForegroundColor Red
    exit $worker.ExitCode
}

# 前台跑 next dev，Ctrl+C 时一并清理 worker
Write-Host "==> 启动 Next.js dev (pnpm dev)..." -ForegroundColor Cyan
try {
    & pnpm dev
} finally {
    Write-Host "==> 收到退出信号，关闭 worker (PID $($worker.Id))..." -ForegroundColor Cyan
    if (-not $worker.HasExited) {
        $worker | Stop-Process -Force -ErrorAction SilentlyContinue
    }
}
