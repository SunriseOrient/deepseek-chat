# chat-demo

[English](README.md) | 简体中文

基于 DeepSeek API 的聊天示例，带独立应用服务端：账号配置在服务端，会话记录存储在服务端，浏览器使用登录时下发的会话密钥直连 AI 服务。

## 运行

准备 Node.js 22.13+ 和 npm：

```sh
git clone https://github.com/deepseek-ai/chat-demo.git
cd chat-demo
npm install
cp server/config.example.json server/config.json   # 填写 jwtSecret、aiApiKey 与 users
```

两个终端分别启动后端与前端：

```sh
npm run server:dev   # 后端监听 http://127.0.0.1:8091
npm run dev          # 前端监听 http://localhost:8090，/api 代理到后端
```

打开 http://localhost:8090 ，用 `server/config.json` 里的账号登录。

生产环境构建前端后启动编译产物，前后端同源：

```sh
npm run build
npm run server:build
npm run server:start
```

## 部署

前后端不分离：单个 Node 22 进程、单个端口——同一个进程同时提供 `/api/*` 与前端页面，
浏览器只访问一个源，不存在跨域。

一条命令完成全部构建：

```sh
npm run build:release   # 前端打包 + 后端打成单文件，组装成 release/
node release/index.js   # 启动：http://127.0.0.1:8091 提供页面，/api/* 提供接口
```

构建产物：

```
release/
  index.js      单文件服务端（依赖已内联，不需要 node_modules）
  config.json   运行配置，取自 server/config.json（缺失时用示例配置）
  dist/         前端静态资源
  data/         SQLite 数据库，首次启动自动创建
```

`release/` 是自包含的：把整个目录复制到任意 Node 22 主机上，执行 `node index.js` 即可。

监听地址与端口可以用环境变量覆盖：

```sh
CHAT_DEMO_HOST=0.0.0.0 CHAT_DEMO_PORT=8090 node release/index.js
```

运行目录（查找 `config.json`、`dist/`、`data/` 的位置）就是 `index.js` 所在目录，
可用 `CHAT_DEMO_HOME` 覆盖。

容器部署（本地构建 → 传压缩包 → 容器内 pm2 重启）见 [deployshell/README.md](deployshell/README.md)：

```sh
bash deployshell/deploy-local.sh    # 构建并打包成 deepseek-chat.tar.gz
# 把压缩包传到部署机后：
bash deployshell/deploy-remote.sh   # 送进容器并用 pm2 重启
```

## 服务端

后端位于 `server/`（Fastify + Node 内置 SQLite），由不入库的 `server/config.json` 配置：

| 字段           | 说明                                                       |
| -------------- | ---------------------------------------------------------- |
| `host` / `port` | 监听地址，默认 `127.0.0.1:8091`                            |
| `jwtSecret`    | 登录令牌签名密钥；更换后所有用户都需要重新登录              |
| `jwtTtlDays`   | 登录令牌有效期（天），默认 30                               |
| `aiApiOrigin`  | 登录时下发给浏览器的 AI 服务地址                            |
| `aiApiKey`     | 登录时下发给浏览器的全局 AI Key                             |
| `databasePath` | SQLite 文件，相对 `server/` 解析，默认 `data/chat.db`       |
| `staticDir`    | 前端产物目录，默认 `../dist`                                |
| `users`        | 账号列表：`username` 配 `password` 或 `passwordHash`，可加 `aiApiKey` |

账号写死在配置里，不开放注册。用 `npm run server:hash <口令>` 生成哈希，写入 `passwordHash`。

接口都在 `/api` 下，除登录外都要带 `Authorization: Bearer <令牌>`：

- `POST /auth/login`、`GET /auth/session`、`POST /auth/logout`
- `GET|POST /sessions`、`GET|PUT|PATCH|DELETE /sessions/:id`
- `POST|GET /files`、`GET|DELETE /files/:id`
- `POST /history/staging`：分批写入导入暂存区（NDJSON，每行一个会话）
- `POST /history/replace`：用暂存区替换当前用户的全部会话；附件由 `POST /files` 事先上传
- `DELETE /history/staging`：放弃未完成的导入

> 安全提示：AI Key 会下发给浏览器。它只存在内存中、不会写入 localStorage 或 IndexedDB，但已登录用户仍可从开发者工具中取出并直接调用 AI 服务。建议给每个账号分配独立的 `aiApiKey` 并定期轮换。

## 功能

- 多会话、自动标题、重命名与删除；编辑提问、重新生成和切换消息分支。
- 流式回答、深度思考、智能搜索、链接阅读与来源引用；支持停止和符合条件的继续生成。
- 附件上传、粘贴与拖拽，语音输入和回复朗读；移动端录音时输入框首行显示实时频谱。
- Markdown、代码高亮、KaTeX 公式和 Mermaid 图表。
- 简体中文与英文、浅色与深色主题、移动端布局、位置设置、历史导入导出。

## 数据

会话与附件原件保存在服务端 SQLite，按账号隔离，浏览器不再保留副本。登录令牌保存在 localStorage，30 天后失效；AI 会话密钥只存在内存中，刷新页面后通过 `GET /api/auth/session` 重新获取。

界面偏好（语言、主题、位置、朗读音色、深度思考与智能搜索开关）仍保存在 localStorage。发送对话、上传附件和使用语音功能时，相应内容会提交给配置的 AI 服务。

设置中的历史导入导出使用 ZIP 格式：前端负责打包与解析，后端在一个事务里替换当前账号的数据。导出包含会话与图片原件，不包含设置或非图片附件原件。格式与保留范围见[历史导入导出](src/services/chat/history/README.md)。

设置 → 数据管理 → 删除所有对话，会在确认后清空该账号的全部会话与附件，停止正在生成的回复并回到新对话。登录状态和其他设置保留，已上传到 AI 服务的文件不受影响。

## 开发

| 命令                  | 用途                                        |
| --------------------- | ------------------------------------------- |
| `npm run dev`         | 启动前端开发服务器                          |
| `npm run build`       | 构建前端到 `dist/`                          |
| `npm run server:dev`  | 以监听模式启动后端                          |
| `npm run server:build`| 编译后端到 `server/dist-server/`            |
| `npm run server:start`| 运行编译后的后端                            |
| `npm run server:hash` | 生成配置文件用的口令哈希                    |
| `npm run type`        | TypeScript 类型检查（前端与后端）           |
| `npm run lint`        | oxlint 检查                                 |
| `npm run format`      | oxfmt 格式化                                |
| `npm run build:release` | 一体化构建，产物在 `release/`              |
| `npm run release:start` | 启动构建产物（`release/index.js`）        |

前端一律请求相对路径 `/api`：开发时由 [rspack.config.ts](rspack.config.ts) 代理到 `http://127.0.0.1:8091`（可用 `BACKEND_ORIGIN` 覆盖），生产时由后端同源提供。

聊天默认使用 `deepseek-flash`，通过 Anthropic 兼容的 Messages / Files API 通信；语音使用 ASR / TTS 接口。请求使用搜索、链接阅读、标题和 `latest_reminder` 等扩展，接入服务需支持相应能力。附件实际支持的格式以服务端校验为准。

```text
src/
  app/                 应用布局、主题与全局样式
  components/          聊天、登录、设置、Markdown 等界面组件
  i18n/                中英文文案
  services/
    api/               AI 请求、SSE、协议类型与后端接口封装
    auth.ts            登录状态与内存中的 AI 会话密钥
    chat/              会话、消息分支、远端存储与历史导入导出
    markdown/          Markdown 解析、代码高亮与图表
    speech/            录音与朗读
  utils/               通用工具
server/
  src/
    auth.ts            令牌签发、口令校验与鉴权钩子
    config.ts          配置读取与校验
    db.ts              SQLite 建表与查询
    routes/            登录、会话、附件与历史导入接口
```

## 许可证

[MIT](LICENSE)。构建会将许可证复制到 `dist/LICENSE`，分发时请一并保留；第三方依赖遵循各自的许可证。
