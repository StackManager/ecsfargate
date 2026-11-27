# 02 — Blueprint: Microservicios (`api` + `audit-service`), Observabilidad JSON y PostgreSQL

**Objetivo:** Construir los **2 microservicios cooperantes en NestJS** (`apps/api` y `apps/audit-service`) junto con el paquete compartido `packages/observability`, integrando persistencia en PostgreSQL, trazabilidad distribuida por `x-correlation-id`, logs estructurados JSON para CloudWatch (`awslogs`) e inyección controlada de fallos para el laboratorio de diagnóstico.

---

## 1. Paquete Compartido: `packages/observability`

Centraliza la observabilidad para garantizar que ambos microservicios emitan **exactamente el mismo esquema JSON en `stdout`** (formato nativo para ECS `awslogs` y CloudWatch Logs Insights):

```text
packages/observability/
├── src/
│   ├── logger.ts            # Fábrica Pino (JSON single-line, redacción de secretos, serializers)
│   ├── correlation.ts       # Constante X-Correlation-Id, generador UUID y propagador
│   └── errors.ts            # AppError tipado (errorCode, statusCode, cause, context)
├── tests/
│   └── logger.test.ts       # Verifica formato JSON y propagación de correlationId
├── package.json
└── tsconfig.json
```

### Esquema Estándar de Log JSON (para CloudWatch Logs Insights)

Cada línea escrita a `stdout` tendrá esta estructura:

```json
{
  "level": "error",
  "time": "2026-11-27T19:30:12.451Z",
  "service": "audit-service",
  "env": "dev",
  "hostname": "ip-10-0-1-42.ec2.internal",
  "correlationId": "8f3c1e2a-6d4b-4b88-9c12-1a2b3c4d5e6f",
  "operation": "POST /internal/audit",
  "statusCode": 500,
  "errorCode": "AUDIT_STORAGE_ERROR",
  "durationMs": 14,
  "msg": "Simulated failure persisting audit event"
}
```

> [!IMPORTANT]
> **Prohibido usar `console.log` o `console.error` en el código de runtime.** Todo registro pasa por el logger de `packages/observability` para que CloudWatch Logs Insights pueda indexar `service`, `correlationId`, `errorCode` y `durationMs` automáticamente.

---

## 2. Microservicio 1: `apps/api` (`tasks-api`, Puerto `3000`)

Microservicio público detrás del ALB (`api(.dev).<domain>`).

| Método y Ruta                 | Propósito              | Interacción con `audit-service` / BD                                                        |
| :---------------------------- | :--------------------- | :------------------------------------------------------------------------------------------ |
| `GET /health`                 | Liveness Probe         | Responde `200 OK`                                                                           |
| `GET /ready`                  | Readiness Probe        | Ejecuta `SELECT 1` en PostgreSQL y opcionalmente ping a `audit-service` (`200` o `503`)     |
| `GET /api/info`               | Observabilidad ECS     | Devuelve `service`, `env`, `version`, `hostname`, `faultInjectionEnabled`                   |
| `GET /api/tasks`              | Listar tareas          | Lee de tabla `tasks` en PostgreSQL                                                          |
| `POST /api/tasks`             | Crear tarea            | Inserta en `tasks` y llama `POST http://audit:4000/internal/audit` con `x-correlation-id`   |
| `PATCH /api/tasks/:id/toggle` | Alternar tarea         | Actualiza `tasks` y registra evento en `audit-service`                                      |
| `DELETE /api/tasks/:id`       | Eliminar tarea         | Elimina en `tasks` y registra evento en `audit-service`                                     |
| `POST /api/chaos/:scenario`   | Laboratorio de errores | Solo activo si `ENABLE_FAULT_INJECTION=true` (devuelve `404` si está desactivado en `prod`) |

### Contrato con `audit-service` (`HttpAuditClient`)

- Lee `AUDIT_SERVICE_URL` (local/AWS Service Connect: `http://audit:4000`).
- Usa `AbortController` con `AUDIT_TIMEOUT_MS` (ej. `1500ms`).
- Propaga siempre `x-correlation-id` y (cuando está habilitado) `x-simulate-error`.
- Si `audit-service` devuelve `5xx`, `api` loguea `errorCode: "UPSTREAM_AUDIT_FAILED"` con el `correlationId` y responde `502 Bad Gateway` al cliente incluyendo `correlationId` en el JSON y en el header.
- Si `audit-service` excede el timeout, `api` loguea `errorCode: "UPSTREAM_AUDIT_TIMEOUT"` y responde `504 Gateway Timeout`.

---

## 3. Microservicio 2: `apps/audit-service` (`audit-service`, Puerto `4000`)

Microservicio **interno** (no expuesto en el ALB; accesible únicamente por `apps/api` vía Docker Compose o **ECS Service Connect**):

| Método y Ruta                 | Propósito           | Detalle                                                                                                |
| :---------------------------- | :------------------ | :----------------------------------------------------------------------------------------------------- |
| `GET /health`                 | Liveness Probe      | Responde `200 OK`                                                                                      |
| `GET /ready`                  | Readiness Probe     | Ejecuta `SELECT 1` en PostgreSQL (`200` o `503`)                                                       |
| `POST /internal/audit`        | Registrar evento    | Valida payload con Zod (`taskId`, `action`, `actorService`), inserta en `audit_events` y retorna `201` |
| `GET /internal/audit/:taskId` | Consultar historial | Devuelve eventos de auditoría de una tarea                                                             |

---

## 4. Arquitectura Modular en NestJS (Capas + DI con Tokens)

```text
apps/api/ (y estructura análoga en apps/audit-service/)
├── src/
│   ├── config/env.ts                       # Validación Zod (AUDIT_SERVICE_URL, ENABLE_FAULT_INJECTION)
│   ├── domain/
│   │   ├── entities/task.entity.ts
│   │   └── ports/                          # Tokens Symbol + interfaces (TaskRepository, AuditClient, ReadinessProbe)
│   ├── application/
│   │   └── task.service.ts                 # @Injectable() con @Inject(TOKEN) por constructor
│   ├── infrastructure/
│   │   ├── db/                             # DatabaseModule (OnApplicationShutdown), pool.ts, migrate.ts, PostgresTaskRepository
│   │   ├── http/http-audit.client.ts       # Cliente resiliente con timeout y propagación x-correlation-id
│   │   └── memory/in-memory-task.repository.ts
│   ├── presentation/http/
│   │   ├── correlation-id.middleware.ts    # Lee/genera x-correlation-id y lo devuelve en response
│   │   ├── http-logging.interceptor.ts     # Log estructurado JSON con durationMs y statusCode
│   │   ├── global-exception.filter.ts      # Serializa AppError/HttpException con correlationId + errorCode
│   │   ├── zod-validation.pipe.ts          # Validación tipada con Zod
│   │   └── controllers/                    # HealthController, InfoController, TasksController, ChaosController
│   ├── app.module.ts                       # Une módulos (HealthModule, TasksModule, ChaosModule)
│   └── main.ts                             # NestFactory.create + app.enableShutdownHooks() (SIGTERM)
└── tests/
    ├── unit/                               # TaskService.test.ts, AuditService.test.ts
    └── integration/                        # app.routes.test.ts (@nestjs/testing + supertest)
```

---

## 5. Escenarios de Fallos Controlados (`ENABLE_FAULT_INJECTION=true`)

Para practicar diagnóstico real en CloudWatch Logs Insights, implementaremos 5 escenarios deterministas (activables vía `POST /api/chaos/:scenario` o header `x-simulate-error` en `POST /api/tasks`):

| Escenario                      | Qué ocurre entre microservicios                                                | Cómo se distingue en logs                                                                                                                          |
| :----------------------------- | :----------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api-validation` / `api-crash` | Falla dentro de `apps/api` antes de llamar a `audit-service`                   | Solo hay evento de error en `/osecs/<env>/api` (`service: "tasks-api"`); cero logs en `/audit` para ese `correlationId`                            |
| `audit-error`                  | `api` llama a `audit-service` y este lanza `AUDIT_STORAGE_ERROR` (`500`)       | Logs en **ambos** servicios: `audit-service` muestra el fallo raíz (`500`) y `tasks-api` muestra `UPSTREAM_AUDIT_FAILED` (`502`)                   |
| `audit-timeout`                | `audit-service` espera `3000ms` antes de responder; `api` corta a los `1500ms` | `tasks-api` registra `UPSTREAM_AUDIT_TIMEOUT` (`504`) a los `~1500ms`; `audit-service` registra la petición completada tarde (`durationMs ~ 3000`) |
| `db-failure`                   | Se fuerza consulta inválida o caída de conexión a PostgreSQL                   | Error `DB_QUERY_FAILED` / `/ready` retorna `503` con detalle de conexión                                                                           |
| `process-crash`                | Termina el proceso de un contenedor (`process.exit(1)`)                        | CloudWatch conserva el último log `fatal` antes de la caída y ECS levanta automáticamente una nueva tarea                                          |

---

## 6. Variables de Entorno Adicionales

| Variable                 | Servicio       | Ejemplo Local       | Uso en AWS ECS                        |
| :----------------------- | :------------- | :------------------ | :------------------------------------ |
| `LOG_LEVEL`              | `api`, `audit` | `debug` / `info`    | `info`                                |
| `AUDIT_SERVICE_URL`      | `api`          | `http://audit:4000` | `http://audit:4000` (Service Connect) |
| `AUDIT_TIMEOUT_MS`       | `api`          | `1500`              | `1500`                                |
| `ENABLE_FAULT_INJECTION` | `api`, `audit` | `true`              | `true` en `dev`, `false` en `prod`    |

---

## 7. Checklist de Verificación de la Fase 02

- [ ] `npm run lint -w packages/observability -w apps/api -w apps/audit-service` sin errores ni `console.log`.
- [ ] `npm run typecheck` en los 3 workspaces sin errores.
- [ ] `npm run test` pasa unit tests y pruebas de rutas HTTP con `@nestjs/testing` + `supertest` (incluyendo `502` por fallo de `audit-service` y `504` por timeout).
- [ ] Cada log emitido en pruebas es JSON válido de una sola línea con `correlationId` y `service`.
- [ ] `ENABLE_FAULT_INJECTION=false` bloquea cualquier intento de simular errores (`404`/`403`).
