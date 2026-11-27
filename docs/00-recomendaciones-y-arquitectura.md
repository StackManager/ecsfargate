# 00 — Recomendaciones de Arquitectura, Seguridad, Estabilidad, Costos y Observabilidad

Antes de escribir la primera línea de código, este documento establece las bases técnicas para que **OsEcs** sea una práctica realista, estable, segura, económica y observable en tu cuenta personal de AWS con **2 microservicios cooperantes en NestJS** (`api` y `audit-service`) y frontend en **React**.

---

## 1. Seguridad (Sin Atajos Innecesarios)

1. **GitHub Actions con OIDC (Cero Access Keys estáticas):**
   - Nunca guardaremos `AWS_ACCESS_KEY_ID` ni `AWS_SECRET_ACCESS_KEY` en GitHub Secrets.
   - Usaremos el proveedor OIDC de AWS IAM (`token.actions.githubusercontent.com`) con una condición estricta sobre el claim `sub` (limitado a tu repositorio y rama/entorno).
2. **Mínimo Privilegio en IAM:**
   - Diferenciar siempre entre **Task Execution Role** (permite a ECS hacer `ecr:GetAuthorizationToken`, bajar imágenes, leer secretos al arrancar y enviar logs a CloudWatch mediante `logs:CreateLogStream` / `logs:PutLogEvents`) y **Task Role** (permisos que usa tu código en tiempo de ejecución).
3. **Secretos fuera del código y de las imágenes Docker:**
   - Credenciales de PostgreSQL generadas y almacenadas en **AWS Secrets Manager** e inyectadas por ECS como variables de entorno seguras en el arranque del contenedor.
   - Nunca hacer `COPY .env` en un `Dockerfile` ni subir `.env` al repositorio.
4. **Aislamiento de Red (Security Groups) y Microservicio Interno:**
   - Solo el **Application Load Balancer (ALB)** recibe tráfico `80/443` desde Internet (`0.0.0.0/0`).
   - `web` y `api` aceptan tráfico público únicamente desde el Security Group del ALB.
   - **`audit-service` NO se expone en el ALB:** acepta tráfico TCP `4000` **exclusivamente** desde el Security Group de `api` dentro del namespace de **ECS Service Connect**.
   - La base de datos (`db` en ECS o RDS) acepta el puerto `5432` **exclusivamente** desde los Security Groups de `api` y `audit-service`.
5. **Protección de Simulación de Errores (`ENABLE_FAULT_INJECTION`):**
   - Los endpoints/headers para provocar fallos controlados estarán habilitados únicamente cuando `ENABLE_FAULT_INJECTION=true` (`local` y `dev`) y **deshabilitados por defecto en `prod`**.
6. **Contenedores Non-Root:**
   - En los stages `prod` de Docker (`api`, `audit-service` y `web`) correrán con usuarios sin privilegios (`node` / `nginx` unprivileged).

---

## 2. Conexiones Estables y Alta Disponibilidad en ECS

Uno de los objetivos principales es lograr conexiones estables entre `web`, `api`, `audit-service`, `db` y los usuarios finales, incluso al escalar tareas o ante fallos parciales.

```mermaid
flowchart TB
    User["Usuario / Navegador"] -- "HTTPS 443" --> R53["Route 53 (app.* / api.*)"]
    R53 --> ALB["ALB + Certificado ACM"]
    ALB -- "Host: app.* -> HTTP :8080" --> Web["ECS Service: web (N tareas)"]
    ALB -- "Host: api.* -> HTTP :3000" --> Api["ECS Service: api (N tareas)"]
    Api -- "Service Connect: audit:4000 (x-correlation-id)" --> Audit["ECS Service: audit (interno, N tareas)"]
    Api -- "Service Connect: db:5432 (o RDS)" --> DB["PostgreSQL"]
    Audit -- "Service Connect: db:5432 (o RDS)" --> DB
    Api -. "awslogs (JSON stdout)" .-> CW["CloudWatch Logs (/osecs/env/api y /audit)"]
    Audit -. "awslogs (JSON stdout)" .-> CW
```

### Prácticas Obligatorias de Estabilidad

| Mecanismo                                             | Qué resuelve                                                                                     | Cómo lo implementaremos                                                                                                                |
| :---------------------------------------------------- | :----------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| **ECS Service Connect**                               | Comunicación estable servicio-a-servicio (`api -> audit` y `-> db`) sin depender de IPs efímeras | Namespace privado (`<env>.osecs.internal`). La API llama a `http://audit:4000` y ambos a `db:5432` vía proxy Envoy gestionado por ECS  |
| **`/health` vs `/ready`**                             | Evitar falsos positivos y cortes al iniciar o perder conexión a BD                               | `/health` valida proceso HTTP (liveness). `/ready` ejecuta `SELECT 1` en PostgreSQL. El ALB consulta `/ready` en `api`                 |
| **ALB Health Check + Deregistration Delay**           | Evitar errores `502/504` durante reemplazo o escalado hacia abajo de tareas                      | `deregistrationDelay: 15s`, `interval: 15s`, `healthyThresholdCount: 2`                                                                |
| **Timeouts y Manejo de Errores entre Microservicios** | Evitar que una lentitud en `audit-service` congele todos los workers de `api`                    | `AuditClient` en `api` usa `AbortController` con timeout explícito (ej. `1500ms`) y mapea fallos a `502` / `504` con `errorCode` claro |
| **Graceful Shutdown (`SIGTERM`)**                     | Cerrar peticiones activas y liberar conexiones del pool antes de matar la tarea                  | NestJS `app.enableShutdownHooks()` + `OnApplicationShutdown` para drenar HTTP y ejecutar `pool.end()` antes de salir                   |
| **ECS Deployment Circuit Breaker**                    | Evitar que un despliegue roto deje el servicio caído                                             | `circuitBreaker: { enable: true, rollback: true }`. Si nuevas tareas fallan el health check, ECS revierte automáticamente              |

---

## 3. Observabilidad con CloudWatch (`awslogs`) y Diagnóstico en 2 Microservicios

Cuando un flujo atraviesa dos microservicios (`api` -> `audit-service`), un `console.log` en texto plano no permite distinguir con rapidez qué servicio falló ni reconstruir una petición bajo tráfico concurrente. En **OsEcs** aplicaremos estas reglas:

1. **Driver `awslogs` explícito en todas las Task Definitions:**
   - Cada servicio escribe a su propio Log Group: `/osecs/<env>/api`, `/osecs/<env>/audit`, `/osecs/<env>/web` y `/osecs/<env>/db`.
2. **Logs JSON estructurados de una línea en `stdout`:**
   - Usaremos **Pino** desde un paquete compartido (`packages/observability`) para que cada evento sea un JSON parseable automáticamente por **CloudWatch Logs Insights** (sin configuraciones complejas de regex).
   - Campos estándar obligatorios: `timestamp`, `level`, `service`, `env`, `hostname`, `correlationId`, `operation`, `statusCode`, `errorCode`, `durationMs`, `msg`.
3. **Propagación de `x-correlation-id` de punta a punta:**
   - `api` lee `x-correlation-id` entrante o genera un UUID.
   - `api` lo envía a `audit-service` en el header `x-correlation-id` y lo devuelve al navegador en la respuesta HTTP.
   - En CloudWatch Logs Insights seleccionamos **ambos Log Groups (`/osecs/dev/api` y `/osecs/dev/audit`)** y filtramos por `correlationId` para ver en segundos en cuál microservicio y en qué línea/operación ocurrió el error.

---

## 4. Estrategia de Base de Datos por Entorno

Definiremos una interfaz común `IDatabaseConstruct` en CDK que expone endpoint, puerto y secreto, permitiendo alternar implementaciones según el entorno:

| Entorno                     | Motor y Alojamiento                                                       | Persistencia                                      | Cuándo usarlo y Advertencias                                                                                                                                                                                          |
| :-------------------------- | :------------------------------------------------------------------------ | :------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`local`**                 | PostgreSQL 16 en Docker Compose                                           | Volumen Docker `pgdata`                           | Desarrollo diario junto con `web`, `api` y `audit-service` con hot-reload                                                                                                                                             |
| **`dev` (Pruebas AWS)**     | PostgreSQL 16 como servicio **ECS Fargate**                               | **Amazon EFS** (Access Point + cifrado en reposo) | Ideal para practicar contenedores, EFS y Service Connect en un solo clúster. **Importante:** usar siempre `desiredCount = 1` y `minHealthyPercent: 0, maxHealthyPercent: 100` para evitar corrupción por doble writer |
| **`prod` (Producción AWS)** | **Amazon RDS PostgreSQL** (configurable `dbStrategy: 'rds' \| 'ecs-efs'`) | EBS gestionado + backups automáticos              | Recomendado para producción real: backups puntuales (PITR), parches gestionados, Multi-AZ y **RDS Proxy** opcional (ver [Blueprint 09](./09-blueprint-endurecimiento-produccion-vpc-nat-rds-proxy.md))                |

> [!WARNING]
> **Regla crítica para PostgreSQL en ECS Fargate (`dev`):** Nunca escales el servicio `db` a `desiredCount > 1` ni permitas despliegues Rolling con 2 tareas vivas a la vez apuntando al mismo volumen EFS, ya que dos procesos `postgres` escribiendo en el mismo `PGDATA` corromperían los archivos de datos.

---

## 5. Control de Costos en Cuenta Personal de AWS

1. **Un solo ALB compartido por entorno:** Host-based routing (`app.*` -> `web`, `api.*` -> `api`). `audit-service` no usa ALB (ahorro adicional y menor superficie de ataque).
2. **Decisión sobre VPC y NAT Gateway (`natGateways`):**
   - Un **NAT Gateway** cuesta ~USD 32/mes + transferencia.
   - En `dev` parametrizamos `natGateways: 0` (subredes públicas de laboratorio con SGs estrictos) o `1` si quieres simular topología privada temporalmente. En `prod`: subredes privadas con NAT Gateway y VPC Endpoints (detalle completo de 3 tiers, NATs por AZ y RDS Proxy en [Blueprint 09](./09-blueprint-endurecimiento-produccion-vpc-nat-rds-proxy.md)).
3. **Retención y nivel de Logs en CloudWatch:**
   - `RetentionDays.ONE_WEEK` (`7` días) en `dev` y `TWO_WEEKS` (`14` días) en `prod`.
   - `LOG_LEVEL=info` por defecto (evitar `debug` masivo en `prod` para no inflar costos de ingesta en CloudWatch).
4. **Presupuesto de AWS (AWS Budgets):** crear una alerta gratuita (ej. USD 15) antes del primer `cdk deploy`.
5. **Pausa rápida y limpieza:** usar `scale-tasks.yml` (`desired_count = 0`) al terminar cada sesión, o `cdk destroy` si estarás días sin practicar.

---

## 6. Convenciones de Dominio y Subdominios

| Entorno     | Subdominio Frontend                                | Subdominio API                 | Microservicio Interno                 |
| :---------- | :------------------------------------------------- | :----------------------------- | :------------------------------------ |
| **`local`** | `http://localhost:5173` (dev) / `:8080` (prod sim) | `http://localhost:3000`        | `http://audit:4000` (Compose)         |
| **`dev`**   | `https://app.dev.<tu-dominio>`                     | `https://api.dev.<tu-dominio>` | `http://audit:4000` (Service Connect) |
| **`prod`**  | `https://app.<tu-dominio>`                         | `https://api.<tu-dominio>`     | `http://audit:4000` (Service Connect) |

---

## 7. Gates de Calidad (SOLID, Modularidad, Lints y Tests)

Todo cambio en `OsEcs` debe respetar:

- **S**ingle Responsibility: rutas HTTP, casos de uso, repositorios Postgres, clientes HTTP entre microservicios y constructs CDK claramente separados.
- **O**pen/Closed: entornos, estrategias de BD y escenarios de fallo extensibles por configuración/mapeo sin reescribir núcleos.
- **L**iskov Substitution: `InMemoryTaskRepository` y `PostgresTaskRepository` intercambiables bajo `TaskRepository`.
- **I**nterface Segregation: contratos pequeños (`ReadinessProbe`, `AuditClient`, `TaskRepository`, `StructuredLogger`).
- **D**ependency Inversion: `TaskService` recibe `TaskRepository`, `AuditClient` y `StructuredLogger` por constructor; `WorkloadStack` recibe `IDatabaseConstruct`.

**Checklist antes de pasar al Blueprint 01:**

- [ ] Confirmar dominio disponible en **Route 53** (Hosted Zone pública).
- [ ] Confirmar región AWS preferida (ej. `us-east-1`).
- [ ] Confirmar gestor de paquetes del monorepo (`npm` workspaces o `pnpm`).
