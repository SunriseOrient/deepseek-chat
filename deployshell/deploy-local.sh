#!/bin/bash

# 关闭调试模式
set +x
# 设置脚本执行模式：遇到错误退出
set -e

# 定义变量
PROJECT_DIR="deepseek-chat"
TEMP_DIR="temp_package"
ARCHIVE="$PROJECT_DIR.tar.gz"

# 显示当前工作目录
echo "当前工作目录: $(pwd)"

# 步骤1: 安装依赖
echo "========================================="
echo "步骤1: 安装依赖"

# 用 npm ci 保证依赖与 package-lock.json 一致，构建结果可复现
npm ci
echo "✅ 依赖安装完成"

# 步骤2: 构建发布产物
echo "========================================="
echo "步骤2: 构建发布产物（前端页面 + 后端单文件）"

# 构建结果在 release/：index.js 是内联依赖的后端，dist/ 是前端静态资源
npm run build:release

if [ ! -f "release/index.js" ]; then
    echo "❌ 错误: 构建失败，release/index.js 未生成"
    exit 1
fi

echo "✅ 构建完成"

# 步骤3: 注入账号与密钥
echo "========================================="
echo "步骤3: 注入账号与密钥"

# 账号与密钥全部来自环境变量：USER_NAME / PASSWORD / JWT_SECRET / DEEPSEEP_KEY
# 监听地址与端口同样可用 HOST/PORT 覆盖，默认按部署容器（0.0.0.0:3004）写入
# PASSWORD 也兼容命令行第一个参数，方便本地调试
ADMIN_PASSWORD="${PASSWORD:-${1:-}}"
export USER_NAME ADMIN_PASSWORD
node -e '
const { randomBytes, scryptSync } = require("node:crypto")
const fs = require("node:fs")
const [file] = process.argv.slice(1)
const N = 16384
const env = (name) => (process.env[name] ?? "").trim()
const config = JSON.parse(fs.readFileSync(file, "utf8"))

const user = config.user ?? { username: "admin" }
if (env("USER_NAME")) user.username = env("USER_NAME")
if (env("PASSWORD")) {
  const salt = randomBytes(16)
  const hash = scryptSync(env("PASSWORD"), salt, 64, { N })
  user.passwordHash = `scrypt$${N}$${salt.toString("base64")}$${hash.toString("base64")}`
  delete user.password
}
config.user = user
delete config.users

if (env("JWT_SECRET")) config.jwtSecret = env("JWT_SECRET")
if (env("DEEPSEEP_KEY")) config.aiApiKey = env("DEEPSEEP_KEY")

config.host = env("HOST") || env("CHAT_DEMO_HOST") || "0.0.0.0"
const port = Number(env("PORT") || env("CHAT_DEMO_PORT") || "3004")
if (Number.isInteger(port) && port > 0 && port <= 65535) config.port = port

fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n")
process.stdout.write("config 常量:\n")
process.stdout.write(JSON.stringify(config, null, 2) + "\n")
' release/config.json

if [ -z "$ADMIN_PASSWORD" ]; then
    echo "⚠️  未设置 PASSWORD，账号口令保持配置里的原值"
fi

# 步骤4: 创建临时打包目录
echo "========================================="
echo "步骤4: 创建临时打包目录"

# 清理旧的临时目录（如果存在）
if [ -d "$TEMP_DIR" ]; then
    echo "清理旧的临时目录..."
    rm -rf "$TEMP_DIR"
fi

mkdir -p "$TEMP_DIR"
echo "✅ 临时目录已创建: $TEMP_DIR"

# 步骤5: 复制文件到临时目录
echo "========================================="
echo "步骤5: 复制文件到临时目录"

# 只打包运行期需要的产物；data/ 是数据库，由部署端保留，不随包分发
for item in index.js config.json package.json dist; do
    if [ -e "release/$item" ]; then
        echo "复制: release/$item"
        cp -r "release/$item" "$TEMP_DIR/"
    else
        echo "⚠️  警告: release/$item 不存在，跳过"
    fi
done

echo "✅ 文件复制完成"

# 步骤6: 打包临时目录
echo "========================================="
echo "步骤6: 打包文件"

echo "正在打包..."
tar -czf "$ARCHIVE" -C "$TEMP_DIR" .

if [ ! -f "$ARCHIVE" ]; then
    echo "❌ 错误: 打包失败，$ARCHIVE 文件未创建"
    rm -rf "$TEMP_DIR"
    exit 1
fi

echo "✅ 打包完成: $ARCHIVE"
echo "文件大小: $(du -h "$ARCHIVE" | cut -f1)"

# 清理临时目录
echo "清理临时目录..."
rm -rf "$TEMP_DIR"

echo "========================================="
echo "✅ 打包完成!"
echo "压缩包: $ARCHIVE"
echo "⚠️  压缩包内含 config.json（jwtSecret 与 AI Key），请勿公开传播"
echo "下一步: 把压缩包上传到部署机 /tmp/，在部署机执行 deployshell/deploy-remote.sh"
