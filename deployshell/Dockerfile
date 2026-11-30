# 容器镜像：Node 22 + pm2。
# 应用产物是自包含的单文件，镜像里不放任何源码或依赖。
FROM node:22-bookworm-slim

# pm2 负责容器内的进程守护与重启
RUN npm install -g pm2

WORKDIR /production/deepseek-chat

EXPOSE 8091

# pm2-runtime 会在容器启动时恢复 pm2 save 保存的进程
CMD ["pm2-runtime", "index.js"]
