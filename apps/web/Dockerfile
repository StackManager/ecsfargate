FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/observability/package.json packages/observability/
COPY apps/api/package.json apps/api/
COPY apps/audit-service/package.json apps/audit-service/
COPY apps/web/package.json apps/web/
COPY infra/package.json infra/

FROM base AS deps
RUN npm ci

FROM deps AS dev
COPY apps/web apps/web
EXPOSE 5173
CMD ["npm", "run", "dev", "-w", "apps/web"]

FROM deps AS builder
COPY apps/web apps/web
RUN npm run build -w apps/web

FROM nginxinc/nginx-unprivileged:1.27-alpine AS prod
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY apps/web/nginx/40-runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh

USER root
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-runtime-config.sh && \
    chmod +x /docker-entrypoint.d/40-runtime-config.sh
USER 101

EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health >/dev/null || exit 1
