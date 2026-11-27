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
COPY packages/observability packages/observability
COPY apps/api apps/api
RUN npm run build -w packages/observability
EXPOSE 3000
CMD ["sh", "-c", "npm run build -w packages/observability && npm run dev -w apps/api"]

FROM deps AS builder
COPY packages/observability packages/observability
COPY apps/api apps/api
RUN npm run build -w packages/observability && npm run build -w apps/api

FROM node:22-alpine AS prod
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/observability/package.json packages/observability/
COPY apps/api/package.json apps/api/
RUN npm ci --omit=dev --workspace=packages/observability --workspace=apps/api --include-workspace-root

COPY --from=builder /app/packages/observability/dist packages/observability/dist
COPY --from=builder /app/apps/api/dist apps/api/dist

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/main.js"]
