FROM node:24-bookworm-slim

WORKDIR /app

ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN npm install -g pnpm@11.28.5 --registry=$NPM_REGISTRY

# 安装依赖（保留 devDependencies 以便构建与执行 prisma migrate）
COPY . .
RUN pnpm install --frozen-lockfile

# 复制源码并构建
RUN pnpm --filter @lowcode/server build

EXPOSE 3000

# 启动顺序：迁移 -> 种子（幂等） -> API
CMD ["sh", "-c", "pnpm --filter @lowcode/server db:migrate && pnpm --filter @lowcode/server db:seed && pnpm --filter @lowcode/server start:prod"]
