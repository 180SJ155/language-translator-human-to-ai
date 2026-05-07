# ============================================================
# wit-app 本地打包脚本
# 用法：在 PowerShell 中执行
#   .\scripts\build-package.ps1
# 产出：language-translator-human-to-ai\wit-app-<版本号>.zip
# ============================================================

$ROOT    = Split-Path -Parent $PSScriptRoot
$SRC     = Join-Path $ROOT "wit-app"
$TMP     = Join-Path $ROOT "_tmp_build"
$VERSION = Get-Date -Format "yyyyMMdd_HHmmss"
$OUT     = Join-Path $ROOT "wit-app-$VERSION.zip"

# 排除目录/文件
$EXCLUDE_DIRS  = @("node_modules", ".next", "draft", ".git")
$EXCLUDE_FILES = @(".env.local", ".env.production")

Write-Host ""
Write-Host "=============================="
Write-Host "  wit-app 打包脚本"
Write-Host "  版本：$VERSION"
Write-Host "=============================="
Write-Host ""

# 1. 清理临时目录
if (Test-Path $TMP) {
    Write-Host "[1/4] 清理旧的临时目录..."
    Remove-Item $TMP -Recurse -Force
}

# 2. robocopy 复制源码（排除不需要的目录和文件）
Write-Host "[2/4] 复制源码（排除 node_modules / .next / .env 等）..."
$robocopyArgs = @($SRC, $TMP, "/E", "/XD") + $EXCLUDE_DIRS + @("/XF") + $EXCLUDE_FILES
robocopy @robocopyArgs | Out-Null

$fileCount = (Get-ChildItem $TMP -Recurse -File).Count
Write-Host "      已复制 $fileCount 个文件"

# 3. 压缩
Write-Host "[3/4] 压缩为 zip..."
if (Test-Path $OUT) { Remove-Item $OUT }
Compress-Archive -Path $TMP -DestinationPath $OUT
$sizeMB = [math]::Round((Get-Item $OUT).Length / 1MB, 2)
Write-Host "      产物大小：$sizeMB MB"

# 4. 清理临时目录
Write-Host "[4/4] 清理临时目录..."
Remove-Item $TMP -Recurse -Force

Write-Host ""
Write-Host "=============================="
Write-Host "  打包完成！"
Write-Host "  文件：$OUT"
Write-Host "=============================="
Write-Host ""
Write-Host "下一步：上传到服务器"
Write-Host "  scp `"$OUT`" zili@172.16.24.54:/home/zili/"
Write-Host ""
