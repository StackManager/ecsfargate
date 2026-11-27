# 04 — Blueprint: Docker Multi-Stage y Entorno Local con 2 Microservicios

**Objetivo:** Configurar Dockerfiles multi-stage (`dev` y `prod`) para `apps/api`, `apps/audit-service` y `apps/web`, junto con **Docker Compose** para que en local cualquier cambio en archivos recargue en caliente con PostgreSQL persistente y podamos inspeccionar logs JSON correlacionados entre ambos microservicios antes de subir a AWS.

---

## 1. Arquitectura Local Obligatoria (`docker-compose.dev.yml`)

```mermaid
flowchart LR
    Browser["Navegador (:5173)"] --> Web["web (target: dev, React Vite HMR)"]
    Browser --> Api["api (target: dev, nest start --watch :3000)"]
    Web -- "API calls" --> Api
    Api -- "HTTP + x-correlation-id -> audit:4000" --> Audit["audit (target: dev, nest start --watch :4000)"]
    Api -- "TCP :5432" --> DB["db (postgres:16-alpine)"]
    Audit -- "TCP :5432" --> DB
    DB --- Vol[("Volume: pgdata")]
```

### Reglas Clave para Hot-Reload Fluido (Windows + Docker Desktop)

1. **Stages separados en cada `Dockerfile` (`api`, `audit-service`, `web`):**
   - `base`: instala dependencias del monorepo (incluyendo `packages/observability`).
   - `dev`: instala devDependencies y ejecuta `nest start --watch` (`api` / `audit`, preservando `emitDecoratorMetadata` que herramientas como `tsx`/esbuild omiten) o `vite --host 0.0.0.0` (`web`).
   - `builder`: compila TypeScript (`packages/observability` y el servicio correspondiente) o Vite build.
   - `prod`: imagen mínima (`node:22-alpine` o `nginxinc/nginx-unprivileged:1.27-alpine`), usuario **non-root** y `HEALTHCHECK`.
2. **Volúmenes en `docker-compose.dev.yml`:**
   - Bind mounts para el código de `apps/api`, `apps/audit-service`, `apps/web` y `packages/observability`, más volúmenes anónimos para `node_modules` para no mezclar binarios de Windows con Linux.
   - Activar `CHOKIDAR_USEPOLLING=true` si es necesario para file-watching estable desde Windows/WSL2.
3. **Dependencias saludables:**
   - `db` expone `healthcheck` (`pg_isready`).
   - `audit` depende de `db` (`service_healthy`).
   - `api` depende de `db` (`service_healthy`) y `audit` (`service_healthy`).

---

## 2. Simulación de Producción en Local (`docker-compose.prod.yml`)

Valida localmente las 3 imágenes exactas que irán a AWS ECR (`target: prod`):

- `api` (`node dist/server.js`, non-root `node`, puerto `3000`, `ENABLE_FAULT_INJECTION=true` opcional en simulación).
- `audit` (`node dist/server.js`, non-root `node`, puerto `4000`, red interna sin necesidad de exponer puerto al navegador).
- `web` (`nginx-unprivileged`, puerto `8080`, inyectando `API_BASE_URL=http://localhost:3000` en runtime).
- `db` (PostgreSQL 16).

---

## 3. Comandos Clave de Operación e Inspección Local de Logs

```bash
# Levantar los 4 servicios locales (db, audit, api, web) con hot-reload
docker compose -f docker-compose.dev.yml up --build

# Seguir logs JSON estructurados de ambos microservicios a la vez
docker compose -f docker-compose.dev.yml logs -f api audit

# Filtrar localmente un correlationId específico entre ambos microservicios (PowerShell)
docker compose -f docker-compose.dev.yml logs api audit | Select-String "<CORRELATION_ID>"

# Probar imágenes exactas de producción en local
docker compose -f docker-compose.prod.yml up --build

# Reset limpio incluyendo volumen de PostgreSQL
docker compose -f docker-compose.dev.yml down -v
```

---

## 4. Checklist de Verificación de la Fase 04

- [ ] `docker compose -f docker-compose.dev.yml up --build` levanta `db`, `audit`, `api` y `web` en estado `healthy`.
- [ ] **Hot-reload API y Audit:** editar un archivo en `apps/api` y en `apps/audit-service` recarga cada servicio en 1–2s sin reconstruir imágenes.
- [ ] **Hot-reload Web:** editar `apps/web/src/App.tsx` actualiza la página vía Vite HMR.
- [ ] **Trazabilidad local:** al provocar un error simulado de `audit-service` desde la UI o `curl`, `docker compose -f docker-compose.dev.yml logs api audit` muestra líneas JSON en ambos servicios con exactamente el mismo `correlationId`.
- [ ] **Imagen `prod`:** `docker compose -f docker-compose.prod.yml up --build` levanta los 3 contenedores non-root saludables.
