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
# 开发机 / CI
bash deployshell/deploy-local.sh <口令>   # 构建并打包成 deepseek-chat.tar.gz

# 上传到部署机 /tmp/ 后，在部署机执行
bash deployshell/deploy-remote.sh
```

前置条件：开发机 Node 22+；部署机有 docker；容器内有 Node 22+ 与 pm2。
容器镜像见 `deployshell/Dockerfile`。

## 两点注意

- 压缩包内含 `config.json`（密钥与口令哈希），属于机密文件，不要公开传播。
- 每次部署会用包里的 `config.json` 覆盖线上的那份，线上直接改配置会在下次部署时丢失。

账号写死一组（admin），口令在打包时用命令行参数注入，算成 scrypt 哈希写进产物配置；
密钥不写进代码库，由部署机上的环境变量 `DEEPSEEP_KEY`、`JWT_SECRET` 提供，部署时注入。
注入后校验，仍是占位值就拒绝部署，线上服务保持原样。
