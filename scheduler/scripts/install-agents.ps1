# install-agents.ps1
# 将 scheduler/agents/ 下的 subagent 定义文件链接到 ~/.claude/agents/

$AgentsDir = Join-Path $PSScriptRoot "..\agents"
$TargetDir = Join-Path $env:USERPROFILE ".claude\agents"

# 确保目标目录存在
if (-not (Test-Path $TargetDir)) {
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    Write-Host "创建目录: $TargetDir"
}

# 复制（或覆盖）agent 文件
$files = Get-ChildItem -Path $AgentsDir -Filter "*.md"
foreach ($file in $files) {
    $dest = Join-Path $TargetDir $file.Name
    Copy-Item -Path $file.FullName -Destination $dest -Force
    Write-Host "已安装: $($file.Name) -> $dest"
}

Write-Host ""
Write-Host "完成! 已安装 $($files.Count) 个 subagent 到 $TargetDir"
Write-Host "这些 agent 对所有项目生效（user-level scope）"
