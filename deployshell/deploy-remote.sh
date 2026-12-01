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
APP_PORT="${APP_PORT:-3004}"
DOCKER_BIN="${DOCKER_BIN:-/usr/local/bin/docker}"
# 宿主机上的数据库备份目录（带时间戳，保留最近 10 份）
BACKUP_ROOT="${BACKUP_ROOT:-/volume1/docker/${PROJECT_NAME}-backups}"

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

echo "正在写入并校验运行配置..."
# 真值在部署时注入：部署机上的 DEEPSEEP_KEY / JWT_SECRET 写进产物配置，
# 没设置的就沿用包里的值。写完立即校验，占位值一旦上线等于没有鉴权。
CONFIG_SCRIPT="$CONTAINER_TMP/${PROJECT_NAME}-config.cjs"
"$DOCKER_BIN" exec -i "$CONTAINER_NAME" sh -c "cat > '$CONFIG_SCRIPT'" <<'JS'
const { readFileSync, writeFileSync } = require('node:fs')
const out = (text) => process.stdout.write(text + '\n')
const err = (text) => process.stderr.write(text + '\n')

const file = process.argv[2]
const config = JSON.parse(readFileSync(file, 'utf8'))
const env = (name) => (process.env[name] ?? '').trim()

const apiKey = env('DEEPSEEP_KEY') || env('DEEPSEEK_KEY')
if (apiKey) {
  config.aiApiKey = apiKey
  out('已写入环境变量 DEEPSEEP_KEY')
}
if (env('JWT_SECRET')) {
  config.jwtSecret = env('JWT_SECRET')
  out('已写入环境变量 JWT_SECRET')
}
writeFileSync(file, JSON.stringify(config, null, 2) + '\n')

const problems = []
const placeholder = (value) =>
  typeof value !== 'string' || value.trim() === '' || value.includes('换成')
if (placeholder(config.jwtSecret)) problems.push('jwtSecret 缺失或仍是占位值')
if (placeholder(config.aiApiKey)) problems.push('aiApiKey 缺失或仍是占位值')

const EXAMPLE_HASH = 'scrypt$16384$c2FsdA==$aGFzaA=='
const user = config.user
if (!user || typeof user !== 'object') {
  problems.push('缺少 user')
} else {
  if (typeof user.password === 'string' && user.password.includes('改成')) {
    problems.push(`用户 ${user.username} 的 password 仍是占位值`)
  }
  if (user.password === EXAMPLE_HASH) {
    problems.push(`用户 ${user.username} 的 password 用的是示例里公开的值`)
  }
  if (user.passwordHash === EXAMPLE_HASH) {
    problems.push(`用户 ${user.username} 的 passwordHash 是示例里的假哈希`)
  }
  if (!user.password && !user.passwordHash) {
    problems.push(`用户 ${user.username} 没有 password 或 passwordHash`)
  }
}

if (problems.length > 0) {
  err('❌ 配置校验未通过：')
  for (const problem of problems) err(`   - ${problem}`)
  err('   密钥：设置 DEEPSEEP_KEY / JWT_SECRET；口令：打包时带参数。')
  process.exit(1)
}
out('✅ 配置校验通过')
JS

"$DOCKER_BIN" exec \
    -e DEEPSEEP_KEY="${DEEPSEEP_KEY:-}" \
    -e JWT_SECRET="${JWT_SECRET:-}" \
    "$CONTAINER_NAME" node "$CONFIG_SCRIPT" "$STAGE_DIR/config.json"

echo "正在停止容器内的 Node 进程..."
# 删掉容器内所有 pm2 进程：旧版本可能用别的名字启动（例如包名 chat-demo），
# 只按名字删会漏掉它，旧进程继续占着端口，新进程绑不上，健康检查还会被旧进程骗过
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "pm2 delete all || true"

echo "正在备份数据库目录..."
# data/ 存放 SQLite，会话与附件都在里面，重新部署时必须保留。
# 同时兼容重构前放在 server/data 的旧结构，避免跨结构升级时旧数据被删除。
DATA_BACKUP="$CONTAINER_TMP/${PROJECT_NAME}-data-backup"
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "
    rm -rf '$DATA_BACKUP' && mkdir -p '$DATA_BACKUP' && \
    if [ -d '$TARGET_DIR/data' ]; then cp -a '$TARGET_DIR/data' '$DATA_BACKUP/data'; fi && \
    if [ -d '$TARGET_DIR/server/data' ]; then cp -a '$TARGET_DIR/server/data' '$DATA_BACKUP/server-data'; fi
"

# 宿主机再留一份带时间戳的备份：容器重建、部署中断、误删都能找回
BACKUP_TS="$(date +%Y%m%d-%H%M%S)"
BACKUP_FILE="${PROJECT_NAME}-data-${BACKUP_TS}.tar.gz"
mkdir -p "$BACKUP_ROOT"
if "$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "cd '$DATA_BACKUP' && tar -czf '$CONTAINER_TMP/$BACKUP_FILE' ." >/dev/null 2>&1; then
    "$DOCKER_BIN" cp "$CONTAINER_NAME:$CONTAINER_TMP/$BACKUP_FILE" "$BACKUP_ROOT/$BACKUP_FILE" >/dev/null 2>&1 || true
    "$DOCKER_BIN" exec "$CONTAINER_NAME" rm -f "$CONTAINER_TMP/$BACKUP_FILE" >/dev/null 2>&1 || true
    echo "✅ 数据库已备份: $BACKUP_ROOT/$BACKUP_FILE"
    OLD_BACKUPS="$(ls -1t "$BACKUP_ROOT"/${PROJECT_NAME}-data-*.tar.gz 2>/dev/null | tail -n +11 || true)"
    if [ -n "$OLD_BACKUPS" ]; then
        printf '%s\n' "$OLD_BACKUPS" | while IFS= read -r old; do rm -f "$old"; done
    fi
fi

echo "正在切换到新版本..."
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "rm -rf '$TARGET_DIR' && mv '$STAGE_DIR' '$TARGET_DIR'"

echo "正在恢复数据库目录..."
# 优先恢复新结构的 data/；只有旧结构的 server-data 时迁移到新位置
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "
    if [ -d '$DATA_BACKUP/data' ]; then
        rm -rf '$TARGET_DIR/data' && cp -a '$DATA_BACKUP/data' '$TARGET_DIR/data'
    elif [ -d '$DATA_BACKUP/server-data' ]; then
        rm -rf '$TARGET_DIR/data' && cp -a '$DATA_BACKUP/server-data' '$TARGET_DIR/data'
    fi
"
# 有备份就必须恢复成功，否则中止启动，避免静默丢数据
if "$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "[ -d '$DATA_BACKUP/data' ] || [ -d '$DATA_BACKUP/server-data' ]"; then
    if ! "$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "[ -d '$TARGET_DIR/data' ]"; then
        echo "❌ 错误: 数据库恢复失败，已中止启动。备份仍在容器 $DATA_BACKUP 与宿主机 $BACKUP_ROOT" >&2
        exit 1
    fi
    echo "✅ 数据库已恢复"
else
    echo "ℹ️  没有历史数据目录，按首次部署处理"
fi

# 给进程留出真正退出的时间，再判断端口
sleep 2

echo "正在检查端口是否已释放..."
# 端口还被占着说明有别的进程在跑，继续启动只会让健康检查被旧进程骗过
PORT_BUSY=0
if "$DOCKER_BIN" exec "$CONTAINER_NAME" node -e "
const s = require('node:net').createConnection(${APP_PORT}, '127.0.0.1')
s.on('connect', () => { process.stdout.write('busy'); s.destroy() })
s.on('error', () => {})
setTimeout(() => process.exit(0), 1000)
" | grep -q busy; then
    PORT_BUSY=1
fi
if [ "$PORT_BUSY" -eq 1 ]; then
    echo "❌ 错误: 容器内端口 ${APP_PORT} 仍被占用，拒绝启动" >&2
    "$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "pm2 list; echo; ss -tlnp 2>/dev/null | grep ${APP_PORT} || netstat -tlnp 2>/dev/null | grep ${APP_PORT} || true" >&2
    exit 1
fi

echo "正在后台启动服务..."
# 产物是自包含的单文件，不需要在容器内再装依赖
# 单实例：不带 -i 时 pm2 走 fork 模式（加了 -i 会变成 cluster）。
# 会话与附件存在同一个 SQLite 文件里，多进程写会互相抢锁
"$DOCKER_BIN" exec "$CONTAINER_NAME" sh -c "cd '$TARGET_DIR' && CHAT_DEMO_HOST='$APP_HOST' CHAT_DEMO_PORT='$APP_PORT' pm2 start index.js --name '$PROJECT_NAME' --update-env && pm2 save && pm2 logs '$PROJECT_NAME' > '$LOG_PATH' 2>&1 &"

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
echo "数据备份: $BACKUP_ROOT"
echo "查看日志: docker exec $CONTAINER_NAME pm2 logs $PROJECT_NAME"
echo "查看进程: docker exec $CONTAINER_NAME pm2 list"
