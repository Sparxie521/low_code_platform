FROM node:24-bookworm-slim AS build
WORKDIR /app
ARG NPM_REGISTRY=https://registry.npmmirror.com
RUN npm install -g pnpm@11.28.5 --registry=$NPM_REGISTRY
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @lowcode/web --filter @lowcode/form-designer --filter @lowcode/flow-designer build

FROM nginx:1.27-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY --from=build /app/apps/form-designer/dist /usr/share/nginx/html/form-designer
COPY --from=build /app/apps/flow-designer/dist /usr/share/nginx/html/flow-designer
EXPOSE 80
