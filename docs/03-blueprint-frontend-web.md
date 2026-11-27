# 03 — Blueprint: Frontend Web (React + Vite + Config en Runtime + Panel de Errores)

**Objetivo:** Crear una interfaz web ligera y modular (`apps/web`) para operar el CRUD de tareas, visualizar qué instancia ECS responde y disparar fallos controlados obteniendo el **`correlationId`** exacto para rastrear el problema en CloudWatch Logs Insights.

---

## 1. Funcionalidades de la Interfaz

1. **Panel "Cluster & Connection Status":**
   - Consulta `GET /api/info` y `GET /ready`.
   - Muestra: `hostname` (ID del contenedor ECS que respondió), `env`, `version`, estado de la BD (`ready` / `degraded`) y un botón **"Refrescar / Probar Balanceo"** para ver cómo el ALB distribuye tráfico entre tareas `api` al escalar.
2. **Panel "Tasks Manager":**
   - Crear tarea (`POST /api/tasks`), alternar estado (`PATCH /api/tasks/:id/toggle`) y eliminar (`DELETE /api/tasks/:id`).
3. **Panel "Laboratorio de Errores y Trazabilidad" (visible cuando `faultInjectionEnabled: true`):**
   - Botones explícitos para disparar cada escenario controlado:
     - _Provocar error interno en `api` (`500`)_
     - _Provocar error en `audit-service` (`502`)_
     - _Provocar timeout hacia `audit-service` (`504`)_
     - _Provocar fallo de BD (`503`)_
   - Banner de diagnóstico que muestra: `statusCode`, `errorCode`, mensaje amigable y el **`correlationId`** con un botón **"Copiar Correlation ID"** para pegarlo directamente en la consulta de CloudWatch Logs Insights.

---

## 2. Arquitectura Modular (SOLID en React)

```text
apps/web/
├── public/
│   └── config.js                  # Placeholder local para window.__APP_CONFIG__
├── nginx/
│   ├── default.conf               # SPA fallback (try_files) + GET /health para el ALB
│   └── 40-runtime-config.sh       # Entrypoint que inyecta API_BASE_URL al arrancar Nginx
├── src/
│   ├── config/
│   │   └── runtimeConfig.ts       # Lee window.__APP_CONFIG__ con fallback a import.meta.env
│   ├── types/
│   │   └── api.ts                 # Contratos Task, ClusterInfo, ReadyStatus, ApiErrorDetail
│   ├── services/
│   │   ├── HttpClient.ts          # Abstracción genérica fetch (propaga x-correlation-id y captura errorCode)
│   │   └── tasksApi.ts            # Cliente específico (CRUD + triggerChaosScenario)
│   ├── hooks/
│   │   ├── useClusterStatus.ts    # Estado y polling/refresco de /api/info y /ready
│   │   └── useTasks.ts            # Estado de tareas y último error trazable
│   ├── components/
│   │   ├── ClusterStatusCard.tsx  # Solo presentación de métricas del clúster
│   │   ├── ChaosLabCard.tsx       # Botones de error controlado + copia de correlationId
│   │   ├── TaskForm.tsx           # Entrada y validación simple del título
│   │   └── TaskList.tsx           # Renderizado de lista y acciones
│   ├── App.tsx
│   └── main.tsx
├── tests/
│   ├── TaskList.test.tsx
│   ├── ChaosLabCard.test.tsx
│   └── App.test.tsx
├── Dockerfile
├── package.json
└── tsconfig.json
```

---

## 3. Patrón Clave para Docker y ECS: Configuración en Runtime

Aplicamos **"Build once, run anywhere"**:

1. `index.html` carga `<script src="/config.js"></script>` antes del bundle de React.
2. En **local (Vite dev)**, `public/config.js` define valores vacíos y `runtimeConfig.ts` usa `import.meta.env.VITE_API_BASE_URL` (ej. `http://localhost:3000`).
3. En **producción / AWS ECS (Nginx)**, `40-runtime-config.sh` genera `/usr/share/nginx/html/config.js` al iniciar el contenedor usando `API_BASE_URL`:

```javascript
window.__APP_CONFIG__ = {
  apiBaseUrl: 'https://api.dev.<tu-dominio>',
  appEnv: 'dev',
};
```

La misma imagen Docker con el mismo SHA funciona en local, `dev` y `prod`.

---

## 4. Estrategia de Testing

- **Vitest + `@testing-library/react` + `jsdom`:**
  - `ClusterStatusCard.test.tsx`: verifica el renderizado de `hostname` y estado `/ready`.
  - `ChaosLabCard.test.tsx`: verifica que al disparar un fallo simulado se muestran `errorCode`, `statusCode` y `correlationId`.
  - `App.test.tsx`: mockea `tasksApi` para probar CRUD y manejo de errores sin levantar backend real.

---

## 5. Checklist de Verificación de la Fase 03

- [ ] `npm run lint -w apps/web` sin errores.
- [ ] `npm run typecheck -w apps/web` sin errores.
- [ ] `npm run test -w apps/web` pasa al 100%.
- [ ] `npm run build -w apps/web` genera `dist/` correctamente.
- [ ] `HttpClient` extrae `correlationId` tanto del header `x-correlation-id` como del cuerpo de error JSON.
