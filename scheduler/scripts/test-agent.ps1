<#
.SYNOPSIS
  快速验证 claude --agent 是否能正常工作（烟雾测试）。

.DESCRIPTION
  手动 spawn 一次 claude --agent <name> --print，喂一个最简 prompt，
  带超时检测。用于排查 "scheduler 无法执行任务" 是否根因在 claude/agent 本身。
  - 正常：几秒~几十秒内退出码 0 并产出 JSON
  - 超时：90 秒无响应 → 判定 agent 异常（卡死/找不到 agent）
  - 非零退出码：claude CLI 报错

.PARAMETER Agent
  要测试的 agent 名（planner / reviewer / developer），默认 planner。

.EXAMPLE
  pwsh scripts/test-agent.ps1                # 测 planner
  pwsh scripts/test-agent.ps1 -Agent reviewer
#>

param(
  [string]$Agent = "planner"
)

$ErrorActionPreference = "Stop"

$prompt = switch ($Agent) {
  "planner"  { '请直接输出最简计划 JSON: {"title":"hello","steps":[],"risks":[],"keyFiles":[],"estimatedFiles":0}' }
  "reviewer" { '请直接输出最简审核 JSON: {"grade":"A","issues":[],"summary":"测试"}' }
  default    { '请直接输出 JSON: {"status":"ok"}' }
}

Write-Host "==> 测试 claude --agent $Agent （90秒超时）" -ForegroundColor Cyan

$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = "claude"
$psi.Arguments = "--agent $Agent --print --max-turns 3 --dangerously-skip-permissions"
$psi.RedirectStandardInput  = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError  = $true
$psi.UseShellExecute = $false
$psi.WorkingDirectory = (Get-Location).Path

try {
  $p = [System.Diagnostics.Process]::Start($psi)
} catch {
  Write-Host "❌ 无法启动 claude —— 请确认 claude 在 PATH 上 (Get-Command claude)" -ForegroundColor Red
  exit 1
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$p.StandardInput.WriteLine($prompt)
$p.StandardInput.Close()

$timedOut = -not $p.WaitForExit(90000)
$sw.Stop()

if ($timedOut) { try { $p.Kill() } catch {} }

$out = $p.StandardOutput.ReadToEnd()
$err = $p.StandardError.ReadToEnd()

Write-Host ("耗时: {0:N1} 秒" -f $sw.Elapsed.TotalSeconds) -ForegroundColor Yellow
Write-Host "退出码: $($p.ExitCode)" -ForegroundColor Yellow

if ($timedOut) {
  Write-Host "状态: ❌ 超时（90秒无响应）—— agent 卡死或未安装" -ForegroundColor Red
  Write-Host "排查: 检查 ~/.claude/agents/$Agent.md 是否存在" -ForegroundColor Yellow
  exit 2
}
if ($p.ExitCode -ne 0) {
  Write-Host "状态: ❌ 非零退出码 —— claude CLI 报错" -ForegroundColor Red
  Write-Host "--- stderr ---" -ForegroundColor Cyan
  Write-Host $err
  exit $p.ExitCode
}

Write-Host "状态: ✅ 正常退出" -ForegroundColor Green
Write-Host "--- stdout (前 500 字符) ---" -ForegroundColor Cyan
Write-Host $out.Substring(0, [Math]::Min(500, $out.Length))
exit 0
