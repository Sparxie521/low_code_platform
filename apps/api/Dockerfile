FROM node:24-bookworm-slim
WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN npm install -g pnpm@11.28.5 --registry=$NPM_REGISTRY
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @lowcode/api build
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/main.js"]
