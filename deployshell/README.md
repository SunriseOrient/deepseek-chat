# deployshell

构建与部署脚本：开发机构建出自包含的运行产物，传到部署机后送进容器，由容器内的 pm2 拉起。

```
开发机                          部署机                    容器
deploy-local.sh      scp       deploy-remote.sh      docker exec
  npm ci                             docker cp ──────▶  pm2 start index.js
  npm run build:release
  → deepseek-chat.tar.gz
```

容器内只有一个 Node 进程、一个端口：`/` 返回页面，`/api/*` 返回接口。

## 用法

```sh
# 开发机
bash deployshell/deploy-local.sh      # 构建并打包成 deepseek-chat.tar.gz

# 上传到部署机 /tmp/ 后，在部署机执行
bash deployshell/deploy-remote.sh
```

前置条件：开发机 Node 22+；部署机有 docker；容器内有 Node 22+ 与 pm2。
容器镜像见 `deployshell/Dockerfile`。

## 两点注意

- 压缩包内含 `config.json`（密钥），属于机密文件，不要公开传播。
- 每次部署会用包里的 `config.json` 覆盖线上的那份，线上直接改配置会在下次部署时丢失。

密钥与账号不写进代码库，由环境变量提供：`DEEPSEEP_KEY`、`JWT_SECRET`、`CHAT_USERS`（JSON 数组）。
打包时产物里是占位值属于正常状态；部署时用部署机上的同名环境变量注入真值，注入后校验，
仍是占位值就拒绝部署，线上服务保持原样。
