#!/bin/bash
# ============================================================
# wit-app 服务器部署脚本
# 用法（在脚本所在目录下执行）：
#   bash deploy.sh                           # 自动选最新 zip
#   bash deploy.sh wit-app-20260507_123456.zip  # 手动指定
# 功能：备份当前版本 → 解压新版本 → 重启 Docker 服务
# ============================================================

set -e  # 任何步骤失败立即退出

# ── 配置 ────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"  # 脚本所在目录
DEPLOY_DIR="$SCRIPT_DIR/wit-app"             # 应用目录
BACKUP_DIR="$SCRIPT_DIR/wit-app-backups"     # 备份目录
ENV_FILE="$DEPLOY_DIR/.env.production"       # 环境变量文件
VERSION=$(date +"%Y%m%d_%H%M%S")

# ── 自动查找最新 zip ─────────────────────────────────────────
if [ -n "$1" ]; then
    # 手动指定：依次尝试原始路径、脚本目录、备份目录
    if [ -f "$1" ]; then
        ZIP_PATH="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
    elif [ -f "$SCRIPT_DIR/$1" ]; then
        ZIP_PATH="$SCRIPT_DIR/$1"
    elif [ -f "$BACKUP_DIR/$1" ]; then
        ZIP_PATH="$BACKUP_DIR/$1"
    else
        ZIP_PATH=""
    fi
else
    # 自动选取脚本同目录下最新的 wit-app-*.zip
    ZIP_PATH=$(ls -t "$SCRIPT_DIR"/wit-app-*.zip 2>/dev/null | head -1)
fi

if [ -z "$ZIP_PATH" ] || [ ! -f "$ZIP_PATH" ]; then
    echo "错误：找不到指定的 zip 文件，请检查文件名或路径"
    exit 1
fi

ZIP_FILE=$(basename "$ZIP_PATH")
echo "使用包：$ZIP_FILE"

echo ""
echo "=============================="
echo "  wit-app 服务器部署脚本"
echo "  版本：$VERSION"
echo "=============================="
echo ""

# ── Step 1：备份当前版本 ─────────────────────────────────────
echo "[1/5] 备份当前版本..."
mkdir -p "$BACKUP_DIR"

if [ -d "$DEPLOY_DIR" ]; then
    BACKUP_FILE="$BACKUP_DIR/wit-app-backup-$VERSION.zip"
    # 备份时排除 .env.production（含密钥，不备份）和 node_modules
    (cd "$(dirname "$DEPLOY_DIR")" && \
        zip -qr "$BACKUP_FILE" "$(basename "$DEPLOY_DIR")" \
            --exclude "$(basename "$DEPLOY_DIR")/.env.production" \
            --exclude "$(basename "$DEPLOY_DIR")/node_modules/*")
    echo "      备份保存至：$BACKUP_FILE"
else
    echo "      首次部署，跳过备份"
fi

# 只保留最近 5 个备份
BACKUP_COUNT=$(ls -t "$BACKUP_DIR"/wit-app-backup-*.zip 2>/dev/null | wc -l)
if [ "$BACKUP_COUNT" -gt 5 ]; then
    echo "      清理旧备份（保留最近 5 个）..."
    ls -t "$BACKUP_DIR"/wit-app-backup-*.zip | tail -n +6 | xargs rm -f
fi

# ── Step 2：停止当前服务 ─────────────────────────────────────
echo "[2/5] 停止当前 Docker 服务..."
if [ -f "$DEPLOY_DIR/docker-compose.yml" ]; then
    cd "$DEPLOY_DIR"
    docker compose --env-file "$ENV_FILE" down --remove-orphans || true
else
    echo "      首次部署，跳过停止步骤"
fi

# ── Step 3：解压新版本 ───────────────────────────────────────
echo "[3/5] 解压新版本..."
TMP_EXTRACT="$SCRIPT_DIR/_tmp_extract_$VERSION"
mkdir -p "$TMP_EXTRACT"

unzip -q "$ZIP_PATH" -d "$TMP_EXTRACT"

# 找到解压出来的实际目录（可能是 _tmp_build 或 wit-app）
EXTRACTED=$(ls "$TMP_EXTRACT" | head -1)
EXTRACTED_PATH="$TMP_EXTRACT/$EXTRACTED"

# 保留现有的 .env.production，不被新文件覆盖
mkdir -p "$DEPLOY_DIR"
# --delete 确保删除目标目录中在新版本里已不存在的旧文件（如 middleware.ts → proxy.ts 改名）
rsync -a --delete \
    --exclude=".env.production" \
    "$EXTRACTED_PATH/" "$DEPLOY_DIR/"

# 清理临时解压目录
rm -rf "$TMP_EXTRACT"
echo "      解压完成"

# ── Step 4：确认 .env.production 存在 ───────────────────────
echo "[4/5] 检查环境变量文件..."
if [ ! -f "$ENV_FILE" ]; then
    echo ""
    echo "  ⚠️  警告：$ENV_FILE 不存在！"
    echo "  请根据 .env.production.example 创建该文件："
    echo "    cp $DEPLOY_DIR/.env.production.example $ENV_FILE"
    echo "    nano $ENV_FILE"
    echo ""
    echo "  创建完成后，手动执行："
    echo "    cd $DEPLOY_DIR"
    echo "    docker compose --env-file $ENV_FILE up -d --build"
    exit 1
fi

# ── Step 5：重启 Docker 服务 ─────────────────────────────────
echo "[5/5] 重启 Docker 服务（构建镜像中，约需 5~10 分钟）..."
cd "$DEPLOY_DIR"
docker compose --env-file "$ENV_FILE" up -d --build

# 删除本次部署包
echo "      清理部署包：$ZIP_FILE"
rm -f "$ZIP_PATH"

echo ""
echo "=============================="
echo "  部署完成！"
echo "  访问地址：http://172.16.24.54:3000"
echo "=============================="
echo ""
echo "查看应用日志：docker compose logs -f app"
echo "查看迁移日志：docker logs wit-migrate"
echo "查看种子日志：docker logs wit-seed"
echo ""
