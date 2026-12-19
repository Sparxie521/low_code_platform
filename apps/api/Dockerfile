FROM node:24-bookworm-slim
WORKDIR /app
RUN npm install -g pnpm@11.28.5
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @lowcode/api build
WORKDIR /app/apps/api
EXPOSE 3000
CMD ["node", "dist/main.js"]
