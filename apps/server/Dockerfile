FROM node:22-bookworm-slim

WORKDIR /app

RUN npm install -g pnpm@11.28.5

# 安装依赖（保留 devDependencies 以便构建与执行 prisma migrate）
COPY apps/server/package.json apps/server/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# 复制源码并构建
COPY apps/server/ ./
RUN pnpm exec prisma generate && pnpm build

EXPOSE 3000

# 启动顺序：迁移 -> 种子（幂等） -> API
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && node prisma/seed.mjs && node dist/src/main.js"]
