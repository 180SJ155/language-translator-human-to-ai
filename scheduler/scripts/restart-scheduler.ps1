<#
.SYNOPSIS
  清理遗留的 scheduler / claude 孤儿进程，并后台重启一个干净的 scheduler 实例。

.DESCRIPTION
  1. 终止所有运行中的 scheduler (node) 进程
  2. 终止 scheduler 派生的 claude.exe 孤儿子进程
     —— 按 --dangerously-skip-permissions + --print 特征识别，
        IDE 的交互式 claude 会话不带这些参数，因此不会被误杀。
  3. 后台（隐藏窗口）启动 scheduler，输出写入 scheduler.log

.PARAMETER NoStart
  只清理，不重启（用于纯停止场景）。

.EXAMPLE
  pwsh scripts/restart-scheduler.ps1            # 清理并重启
  pwsh scripts/restart-scheduler.ps1 -NoStart   # 仅清理停止
#>

param(
  [switch]$NoStart
)

$ErrorActionPreference = "SilentlyContinue"
$projectRoot = Split-Path -Parent $PSScriptRoot

Write-Host "==> 1. 清理运行中的 scheduler node 进程..." -ForegroundColor Cyan
$schedulerNodes = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine -match "scheduler" -and $_.CommandLine -match "index\.ts" }

if ($schedulerNodes) {
  foreach ($n in $schedulerNodes) {
    Write-Host "    kill node.exe (PID $($n.ProcessId))"
    Stop-Process -Id $n.ProcessId -Force
  }
} else {
  Write-Host "    无"
}

Write-Host "==> 2. 清理 scheduler 派生的 claude.exe headless agent 进程..." -ForegroundColor Cyan
# scheduler 启动 headless agent 时固定带 --dangerously-skip-permissions 与 --print，
# IDE 交互式 claude 会话不带这些参数 —— 以此区分，避免误杀 IDE 会话。
$claudeAgents = Get-CimInstance Win32_Process -Filter "Name = 'claude.exe'" |
  Where-Object { $_.CommandLine -and $_.CommandLine -match "dangerously-skip-permissions" }

if ($claudeAgents) {
  foreach ($c in $claudeAgents) {
    Write-Host "    kill claude.exe (PID $($c.ProcessId))"
    Stop-Process -Id $c.ProcessId -Force
  }
} else {
  Write-Host "    无"
}

Start-Sleep -Seconds 1

if ($NoStart) {
  Write-Host "==> 已停止（-NoStart，不重启）" -ForegroundColor Green
  exit 0
}

Write-Host "==> 3. 后台启动 scheduler..." -ForegroundColor Cyan
Set-Location $projectRoot
$logFile = Join-Path $projectRoot "scheduler.log"

# 用 cmd 包一层实现 stdout/stderr 合并写入同一日志文件；
# -WindowStyle Hidden 使其独立于当前终端，关闭终端后仍持续运行。
Start-Process -FilePath "cmd.exe" `
  -ArgumentList "/c pnpm run serve > `"$logFile`" 2>&1" `
  -WindowStyle Hidden

Start-Sleep -Seconds 2
Write-Host "    已启动，日志: $logFile" -ForegroundColor Green
Write-Host "    状态接口: http://localhost:3001/status" -ForegroundColor Green
Write-Host ""
Write-Host "提示: 查看实时日志  ->  Get-Content -Wait $logFile" -ForegroundColor DarkGray
Write-Host "提示: 停止 scheduler ->  pwsh scripts/restart-scheduler.ps1 -NoStart" -ForegroundColor DarkGray
