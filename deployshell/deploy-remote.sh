#!/bin/bash

# 在部署机（宿主机）执行：把压缩包送进容器，并在容器内完成解压与重启。
# 容器内需已安装 Node 22 与 pm2；容器内 pm2 进程名与 PROJECT_NAME 一致。

set -euo pipefail

PROJECT_NAME="deepseek-chat"
# 压缩包默认放在部署机 /tmp/ 下，也可作为第一个参数传入
ARCHIVE_PATH="${1:-/tmp/${PROJECT_NAME}.tar.gz}"
CONTAINER_NAME="${CONTAINER_NAME:-$PROJECT_NAME}"
CONTAINER_TMP="/tmp"
TARGET_DIR="/production/${PROJECT_NAME}"
LOG_PATH="/tmp/${PROJECT_NAME}.log"
# 容器内监听地址：必须是 0.0.0.0，否则宿主机映射的端口访问不到
APP_HOST="${APP_HOST:-0.0.0.0}"
# 容器内服务端口，需与 config.json 里的 port 一致
APP_PORT="${APP_PORT:-8091}"
DOCKER_BIN="${DOCKER_BIN:-/usr/local/bin/docker}"

# docker 命令位置可覆盖
if [ ! -x "$DOCKER_BIN" ]; then
    DOCKER_BIN="$(command -v docker || true)"
fi
if [ -z "$DOCKER_BIN" ]; then
    echo "未找到 docker 命令" >&2
    exit 1
fi

if [[ ! -f "$ARCHIVE_PATH" ]]; then
    echo "未找到压缩包: $ARCHIVE_PATH" >&2
    exit 1
fi

if ! "$DOCKER_BIN" ps -a --format '{{.Names}}' | grep -Fx "$CONTAINER_NAME" >/dev/null 2>&1; then
    echo "未找到容器: $CONTAINER_NAME" >&2
    exit 1
fi

echo "正在将压缩包拷入容器..."
"$DOCKER_BIN" cp "$ARCHIVE_PATH" "$CONTAINER_NAME":"$CONTAINER_TMP"/

echo "正在解压缩到暂存目录..."
# 先解到暂存目录再处理：下面任何一步不过就直接退出，线上进程与目录都不动
STAGE_DIR="$CONTAINER_TMP/${PROJECT_NAME}-stage"
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "rm -rf '$STAGE_DIR' && mkdir -p '$STAGE_DIR' && tar -xzf '$CONTAINER_TMP/$(basename "$ARCHIVE_PATH")' -C '$STAGE_DIR' --strip-components=1"

echo "正在写入运行配置..."
# 真值在部署时注入：部署机上的环境变量写进产物配置
# DEEPSEEP_KEY / JWT_SECRET / CHAT_USERS（JSON 数组），没设置的就沿用包里的值
"$DOCKER_BIN" exec \
    -e DEEPSEEP_KEY="${DEEPSEEP_KEY:-}" \
    -e JWT_SECRET="${JWT_SECRET:-}" \
    -e CHAT_USERS="${CHAT_USERS:-}" \
    "$CONTAINER_NAME" sh -c "cd '$STAGE_DIR' && node apply-secrets.mjs config.json"

echo "正在校验运行配置..."
# 占位值一旦上线，jwtSecret 与口令都是公开的，等于没有鉴权
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "cd '$STAGE_DIR' && node check-config.mjs config.json"

echo "正在停止容器内的 Node 进程..."
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "pm2 delete '$PROJECT_NAME' || true"

echo "正在备份数据库目录..."
# data/ 存放 SQLite，会话与附件都在里面，重新部署时必须保留
DATA_BACKUP="$CONTAINER_TMP/${PROJECT_NAME}-data-backup"
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "rm -rf '$DATA_BACKUP' && if [ -d '$TARGET_DIR/data' ]; then cp -a '$TARGET_DIR/data' '$DATA_BACKUP'; fi"

echo "正在切换到新版本..."
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "rm -rf '$TARGET_DIR' && mv '$STAGE_DIR' '$TARGET_DIR'"

echo "正在恢复数据库目录..."
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "if [ -d '$DATA_BACKUP' ]; then rm -rf '$TARGET_DIR/data' && mv '$DATA_BACKUP' '$TARGET_DIR/data'; fi"

echo "正在后台启动服务..."
# 产物是自包含的单文件，不需要在容器内再装依赖
# --instances 1：单实例。会话与附件都存在同一个 SQLite 文件里，多进程写会互相抢锁，
# 所以固定用 pm2 的 fork 模式跑一个进程，不用 cluster 模式
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "cd '$TARGET_DIR' && CHAT_DEMO_HOST='$APP_HOST' CHAT_DEMO_PORT='$APP_PORT' pm2 start index.js --name '$PROJECT_NAME' --instances 1 --update-env && pm2 save && pm2 logs '$PROJECT_NAME' > '$LOG_PATH' 2>&1 &"

echo "正在做健康检查..."
HEALTH_CMD="node -e \"fetch('http://127.0.0.1:${APP_PORT}/api/health').then(r=>r.json()).then(j=>{console.log('健康检查通过: '+JSON.stringify(j))}).catch(e=>{console.error('健康检查失败: '+e.message);process.exit(1)})\""

HEALTHY=0
for _ in $(seq 1 15); do
    if "$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "$HEALTH_CMD"; then
        HEALTHY=1
        break
    fi
    sleep 1
done

if [ "$HEALTHY" -ne 1 ]; then
    echo "❌ 错误: 健康检查未通过，最近日志如下" >&2
    "$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "pm2 logs '$PROJECT_NAME' --lines 50 --nostream || true" >&2
    exit 1
fi

echo "部署完成，服务已在容器内运行。"
echo "查看日志: docker exec $CONTAINER_NAME pm2 logs $PROJECT_NAME"
echo "查看进程: docker exec $CONTAINER_NAME pm2 list"
