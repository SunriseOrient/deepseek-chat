# deployshell

构建与部署脚本。整体思路：开发机构建出**自包含的运行产物**，传到部署机后送进容器，
由容器内的 pm2 拉起——容器里不再编译、不再联网装依赖。

```
开发机                      部署机（宿主机）                容器
deploy-local.sh   scp      deploy-remote.sh         docker exec
   npm ci                    docker cp ────────────▶  /tmp/deepseek-chat.tar.gz
   npm run build:release                              ├─ pm2 delete
   → deepseek-chat.tar.gz                            ├─ 解压到 /production/deepseek-chat
                                                   └─ pm2 start index.js
```

容器内只有一个 Node 进程、一个端口：`/` 返回页面，`/api/*` 返回接口，同源同端口。

## 前置条件

| 位置 | 要求 |
| ---- | ---- |
| 开发机 | Node 22.13+、npm、bash |
| 部署机 | bash、docker（当前用户可 `docker exec`） |
| 容器内 | Node 22.13+（需要 `node:sqlite`）、pm2 |

容器镜像可以用 `deployshell/Dockerfile` 构建：

```sh
docker build -t deepseek-chat deployshell
docker run -d --name deepseek-chat -p 8091:8091 deepseek-chat
```

容器端口映射的宿主机端口按需调整；容器内服务端口由 `config.json` 的 `port` 决定，
默认 `8091`。

## 一、构建打包（开发机执行）

```sh
bash deployshell/deploy-local.sh
```

脚本会依次：

1. `npm ci` 安装依赖；
2. `npm run build:release` 构建前端页面与后端单文件，产物在 `release/`；
3. 把 `release/` 里的 `index.js`、`config.json`、`package.json`、`dist/` 打进
   `deepseek-chat.tar.gz`。

> ⚠️ 压缩包内含 `config.json`（`jwtSecret` 与 AI Key），属于机密文件，不要公开传播。
> 该压缩包已被 `.gitignore` 排除。

`config.json` 取自 `server/config.json`；若该文件不存在，构建会用
`server/config.example.json` 顶上并给出告警，**部署前务必先填好真实密钥**。

## 二、上传

把 `deepseek-chat.tar.gz` 传到部署机的 `/tmp/`：

```sh
scp deepseek-chat.tar.gz user@deploy-host:/tmp/
```

## 三、部署（部署机执行）

```sh
bash deployshell/deploy-remote.sh
# 或指定压缩包路径
bash deployshell/deploy-remote.sh /tmp/other.tar.gz
```

脚本会：

1. 把压缩包 `docker cp` 进容器的 `/tmp/`；
2. `pm2 delete` 停掉旧进程；
3. **备份 `data/` 目录**（SQLite 数据库，会话与附件都在里面）；
4. 清空 `/production/deepseek-chat` 并解压新产物；
5. 把 `data/` 放回原位——重新部署不丢历史数据；
6. `pm2 start index.js --name deepseek-chat --instances 1`，并 `pm2 save`；
7. 轮询 `http://127.0.0.1:8091/api/health` 做健康检查，失败时打印最近 50 行日志并以非零码退出。

## pm2 单实例

进程由容器内的 pm2 托管，**固定单实例**（fork 模式，`--instances 1`），不用 cluster 模式：

- 会话与附件都存在同一个 SQLite 文件（`data/chat.db`）里，多进程写会互相抢文件锁；
- 登录令牌是无状态 JWT，横向扩容前还得先解决数据库，多开进程没有收益；
- 容器内单端口单进程，日志与排查路径都更简单。

```sh
docker exec deepseek-chat pm2 list                       # 进程状态
docker exec deepseek-chat pm2 logs deepseek-chat         # 实时日志
docker exec deepseek-chat pm2 describe deepseek-chat     # 重启次数、内存占用
docker exec deepseek-chat cat /tmp/deepseek-chat.log     # 部署脚本落盘的日志
```

`pm2 save` 已执行，容器重启时（镜像的 CMD 是 `pm2-runtime`）会自动恢复这个进程。

可用环境变量覆盖默认值：

| 变量 | 默认值 | 说明 |
| ---- | ------ | ---- |
| `CONTAINER_NAME` | `deepseek-chat` | 目标容器名 |
| `APP_HOST` | `0.0.0.0` | 容器内监听地址，必须是 `0.0.0.0` 才能被端口映射访问 |
| `APP_PORT` | `8091` | 容器内服务端口，需与 `config.json` 的 `port` 一致 |
| `DOCKER_BIN` | `/usr/local/bin/docker` | docker 可执行文件路径 |

## 数据目录

`/production/deepseek-chat/data/chat.db` 是 SQLite 数据库，存会话与附件原件。
部署脚本会在覆盖部署目录前备份它、部署后还原它。若要**清空数据**，手动删除该目录再部署：

```sh
docker exec deepseek-chat rm -rf /production/deepseek-chat/data
bash deployshell/deploy-remote.sh
```

## Nginx 参考配置

应用自己托管前端页面，Nginx 只需把整个域名转发到容器端口：

```nginx
server {
    listen 80;
    server_name chat.example.com;

    location / {
        proxy_pass http://127.0.0.1:8091;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        # 附件上传上限需与后端 bodyLimit（64MB）匹配
        client_max_body_size 64m;
        # 历史导入为长耗时请求，放宽超时
        proxy_read_timeout 300s;
    }
}
```

## 排查

```sh
docker exec deepseek-chat ls -la /production/deepseek-chat
docker exec deepseek-chat pm2 list
```

常见问题：

- **页面打不开、接口正常**：检查 `APP_HOST` 是否为 `0.0.0.0`；
- **健康检查一直失败**：多半是 `config.json` 缺失或密钥没填，看 `pm2 logs` 里的启动报错；
- **历史数据不见了**：确认 `/production/deepseek-chat/data` 仍在，必要时从备份还原。
