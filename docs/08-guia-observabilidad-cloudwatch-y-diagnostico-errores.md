# 08 — Guía Práctica: Observabilidad con CloudWatch (`awslogs`) y Diagnóstico de Errores

**Objetivo:** Aprender a diagnosticar incidentes reales en una arquitectura de **2 microservicios (`api` y `audit-service`)** usando **logs estructurados JSON enviados por ECS `awslogs`** y consultas cruzadas en **CloudWatch Logs Insights**.

---

## 1. Flujo de Trazabilidad End-to-End

```mermaid
sequenceDiagram
    participant UI as "Web UI"
    participant ALB as "ALB"
    participant API as "tasks-api (:3000)"
    participant AUD as "audit-service (:4000)"
    participant CW as "CloudWatch Logs (awslogs)"

    UI->>ALB: POST /api/tasks (x-simulate-error: audit-error)
    ALB->>API: Forward + genera/lee x-correlation-id = cid-123
    API->>CW: JSON log (service=tasks-api, correlationId=cid-123)
    API->>AUD: POST /internal/audit (header x-correlation-id: cid-123)
    AUD->>CW: JSON ERROR (service=audit-service, errorCode=AUDIT_STORAGE_ERROR, correlationId=cid-123)
    AUD-->>API: HTTP 500
    API->>CW: JSON ERROR (service=tasks-api, errorCode=UPSTREAM_AUDIT_FAILED, statusCode=502, correlationId=cid-123)
    API-->>UI: HTTP 502 + correlationId=cid-123
```

---

## 2. Contrato de Logs Estructurados (`awslogs` + Pino)

Todos los contenedores envían JSON de una sola línea a `stdout`, capturado por el driver `awslogs` de ECS hacia:

- `/osecs/<env>/api`
- `/osecs/<env>/audit`
- `/osecs/<env>/web`
- `/osecs/<env>/db` (en `dev`)

### Campos Clave Indexados Automáticamente por CloudWatch

| Campo JSON      | Ejemplo                                  | Para qué sirve al diagnosticar                                                    |
| :-------------- | :--------------------------------------- | :-------------------------------------------------------------------------------- |
| `level`         | `"info"`, `"warn"`, `"error"`, `"fatal"` | Filtrar fallos rápidamente                                                        |
| `service`       | `"tasks-api"` o `"audit-service"`        | Saber **qué microservicio** emitió el evento                                      |
| `env`           | `"dev"` / `"prod"`                       | Evitar mezclar entornos                                                           |
| `hostname`      | `"ip-10-0-1-42..."`                      | Identificar **qué tarea ECS específica** tuvo el problema al escalar a N réplicas |
| `correlationId` | `"8f3c1e2a-..."`                         | Unir toda la historia de una petición entre `api` y `audit-service`               |
| `operation`     | `"POST /internal/audit"`                 | Endpoint o acción exacta                                                          |
| `statusCode`    | `500`, `502`, `504`                      | Distinguir el fallo origen (`500`) del fallo propagado (`502`/`504`)              |
| `errorCode`     | `"AUDIT_STORAGE_ERROR"`                  | Código de error estable y buscable                                                |
| `durationMs`    | `1504`                                   | Detectar timeouts y cuellos de botella                                            |

---

## 3. Consultas Listas para CloudWatch Logs Insights

En la consola de AWS ve a **CloudWatch -> Logs -> Logs Insights**, selecciona **ambos Log Groups a la vez**:

- `/osecs/dev/api`
- `/osecs/dev/audit`

### Consulta 1: Rastrear una petición fallida por `correlationId` (La más usada)

Pega el `correlationId` que mostró la UI o la respuesta HTTP:

```sql
fields @timestamp, service, hostname, level, operation, statusCode, errorCode, durationMs, msg
| filter correlationId = "<PEGA_AQUI_EL_CORRELATION_ID>"
| sort @timestamp asc
```

**Cómo leer el resultado:** verás cronológicamente primero la entrada en `tasks-api`, luego la llamada en `audit-service`, dónde ocurrió el primer `error` y qué código propagó `tasks-api`.

### Consulta 2: Resumen de errores por microservicio y `errorCode`

```sql
fields @timestamp, service, errorCode, statusCode, correlationId, msg
| filter level in ["error", "fatal"]
| stats count(*) as totalErrors by service, errorCode, statusCode
| sort totalErrors desc
```

### Consulta 3: Detectar peticiones lentas y timeouts (`durationMs > 1000`)

```sql
fields @timestamp, service, operation, durationMs, statusCode, correlationId
| filter durationMs > 1000
| sort durationMs desc
| limit 25
```

### Consulta 4: Diagnóstico por tarea ECS (`hostname`) cuando hay múltiples réplicas

```sql
fields @timestamp, service, hostname, level, errorCode, msg
| filter level = "error"
| stats count(*) as errors by service, hostname, errorCode
```

---

## 4. Laboratorio Guiado: 5 Escenarios de Error para Diagnosticar

Con `ENABLE_FAULT_INJECTION=true` en `dev`, usa el panel **"Laboratorio de Errores"** de la UI (o `curl`) y diagnostica cada caso en CloudWatch Logs Insights:

| #     | Qué disparar                           | Qué observarás en la UI / `curl`                 | Qué verás en CloudWatch Logs Insights (Causa Raíz)                                                                                                                                 |
| :---- | :------------------------------------- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1** | **Error interno en `api`**             | `500` `API_SIMULATED_ERROR` + `correlationId`    | Solo aparecen logs en `tasks-api`. **No hay ningún log en `audit-service`** -> confirma que la petición falló antes de salir de `api`                                              |
| **2** | **Error interno en `audit-service`**   | `502` `UPSTREAM_AUDIT_FAILED` + `correlationId`  | `audit-service` registra `500` `AUDIT_STORAGE_ERROR`; milisegundos después `tasks-api` registra `502` `UPSTREAM_AUDIT_FAILED` -> confirma fallo del downstream `audit-service`     |
| **3** | **Timeout hacia `audit-service`**      | `504` `UPSTREAM_AUDIT_TIMEOUT` + `correlationId` | `tasks-api` corta a los `~1500ms` (`504`); `audit-service` registra la petición `~1.5s` más tarde con `durationMs ~ 3000` -> confirma latencia en `audit-service`, no caída de red |
| **4** | **Fallo de Base de Datos**             | `503` `DB_QUERY_FAILED` y `/ready` en `503`      | Error de conexión/query contra `db:5432` tanto en `tasks-api` como en `audit-service` + tareas marcadas _Unhealthy_ en ALB si `/ready` cae                                         |
| **5** | **Crash de proceso (`process-crash`)** | Conexión reseteada / `502` puntual               | En CloudWatch aparece el último log `fatal` del `hostname` caído y en ECS Events ves el reemplazo automático de la tarea                                                           |

### Ejercicio Práctico Paso a Paso

1. En `https://app.dev.<tu-dominio>`, pulsa **"Provocar error en audit-service"**.
2. Copia el `correlationId` mostrado en el banner de error.
3. Ejecuta la **Consulta 1** en CloudWatch Logs Insights sobre `/osecs/dev/api` y `/osecs/dev/audit`.
4. Comprueba en la línea de tiempo:
   - ¿Qué `hostname` de `api` atendió?
   - ¿Qué `hostname` de `audit-service` recibió la llamada?
   - ¿Cuál fue el `errorCode` original frente al `errorCode` devuelto al usuario?
5. Repite con **"Timeout hacia audit-service"** y compara `durationMs` entre ambos servicios.

---

## 5. Alertas Básicas y Control de Costos en CloudWatch

- **Metric Filter de Errores:** En Blueprint 05 definimos un Metric Filter sobre `{ $.level = "error" }` para graficar errores por minuto sin pagar herramientas APM externas.
- **Buenas prácticas de costo en CloudWatch:**
  - Mantén `LOG_LEVEL=info` en `prod` (usa `debug` solo temporalmente en `dev`).
  - Nunca imprimas payloads gigantes o dumps completos dentro de los logs JSON.
  - Conserva la retención configurada (`7` días en `dev`, `14` en `prod`) para evitar acumulación histórica innecesaria.
