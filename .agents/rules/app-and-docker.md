# Reglas de Aplicación, Observabilidad y Docker (`apps/*`, `packages/observability`, `docker-compose`)

## Microservicios Backend en NestJS (`apps/api` y `apps/audit-service`)

- **Stack obligatorio:** ambos microservicios usan **NestJS** con TypeScript (`experimentalDecorators: true`, `emitDecoratorMetadata: true`) e inyección de dependencias mediante tokens (`@Inject(...)`).
- **Dos microservicios cooperantes:**
  - `apps/api` (`tasks-api`, `:3000`): expuesto detrás del ALB; atiende `/health`, `/ready`, `/api/info`, `/api/tasks` y llama a `audit-service` vía `HttpAuditClient` con timeout explícito (`AbortController`) y `x-correlation-id`.
  - `apps/audit-service` (`audit-service`, `:4000`): servicio **interno** (sin ALB público); atiende `/health`, `/ready`, `POST /internal/audit` y `GET /internal/audit/:taskId`.
- **Logs JSON estructurados (`packages/observability`):**
  - Prohibido usar `console.log`/`console.error` en runtime. Todo servicio usa el logger Pino compartiendo esquema JSON de una línea (`service`, `env`, `hostname`, `correlationId`, `operation`, `statusCode`, `errorCode`, `durationMs`, `msg`) para indexación en CloudWatch `awslogs`.
  - Propaga `x-correlation-id` entre `api` y `audit-service` y devuélvelo en headers y cuerpos de error.
- **Inyección de fallos controlada:** toda ruta o header de caos requiere `ENABLE_FAULT_INJECTION=true` (nunca activo por defecto en `prod`).
- **Estabilidad DB y Shutdown:** configura `pg.Pool` con timeouts explícitos y backoff inicial; activa `app.enableShutdownHooks()` en NestJS y cierra `pool.end()` en `OnApplicationShutdown`.

## Frontend (`apps/web`)

- Aplica **Build Once, Run Anywhere**: lee configuración desde `window.__APP_CONFIG__` (inyectado al iniciar Nginx) con fallback a `import.meta.env`.
- Muestra el `hostname` de la tarea ECS y un panel de errores trazables que exponga `errorCode`, `statusCode` y `correlationId` copiable para CloudWatch Logs Insights.

## Docker y Entorno Local (`docker-compose`)

- Dockerfiles multi-stage (`base`, `dev`, `builder`, `prod`) para `api`, `audit-service` y `web`: stage `prod` sobre `alpine`, usuario **non-root** y `HEALTHCHECK`.
- `docker-compose.dev.yml` (`local` obligatorio): levanta `db` (`postgres:16-alpine` con `pgdata`), `audit`, `api` y `web` usando `target: dev`, bind mounts de código y volumen anónimo para `node_modules` garantizando hot-reload inmediato al editar archivos (`docker compose -f docker-compose.dev.yml up --build`).
- `docker-compose.prod.yml`: valida las 3 imágenes `target: prod` localmente antes de publicar en ECR.
