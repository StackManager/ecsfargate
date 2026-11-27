# OsEcs — Blueprint de Práctica: ECS Fargate, AWS CDK, Microservicios, CloudWatch (`awslogs`) y OIDC

Bienvenido al laboratorio práctico **OsEcs**. Este proyecto está diseñado para aprender, construir y operar paso a paso una arquitectura moderna de **2 microservicios cooperantes** en **AWS ECS con Fargate** usando **AWS CDK (TypeScript)**, **Docker / Docker Compose**, **GitHub Actions con OIDC** (sin claves estáticas de AWS), subdominios estables (`app.*` y `api.*`) con **HTTPS**, **ECS Service Connect**, escalado de tareas (`desiredCount`) y **observabilidad con logs estructurados JSON vía `awslogs` en CloudWatch Logs Insights** para diagnosticar fallos reales.

> [!IMPORTANT]
> **Metodología de trabajo paso a paso:** No implementaremos todo de un solo golpe. Cada fase tiene su propio blueprint con objetivos claros, ejemplos SOLID y un checklist de verificación (lint, typecheck, tests y despliegue). No avanzaremos al siguiente blueprint sin validar el actual.

---

## Stack Tecnológico

| Capa                                                     | Tecnología                                                 | Propósito en OsEcs                                                                                                                                   |
| :------------------------------------------------------- | :--------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend (`apps/web`)**                                | **React** (obligatorio) + Vite + TypeScript + Nginx (prod) | SPA con CRUD de tareas, monitor de instancias del clúster y panel simulador de errores con `correlationId`                                           |
| **Microservicio Público (`apps/api`)**                   | **NestJS** (obligatorio) + TypeScript + Zod + `pg`         | API REST pública (`/health`, `/ready`, `/api/info`, `/api/tasks`), propaga `x-correlation-id` y llama a `audit-service`                              |
| **Microservicio Interno (`apps/audit-service`)**         | **NestJS** (obligatorio) + TypeScript + Zod + `pg`         | Microservicio interno (sin ALB público) alcanzado vía Service Connect (`audit:4000`); registra eventos de auditoría e inyección controlada de fallos |
| **Observabilidad Compartida (`packages/observability`)** | Pino JSON Logger + Correlation ID                          | Esquema JSON único hacia `stdout` para `awslogs` y consultas cruzadas en CloudWatch Logs Insights                                                    |
| **Base de datos**                                        | PostgreSQL 16                                              | En local vía Docker Compose; en `dev` sobre ECS Fargate + EFS; en `prod` vía RDS (configurable)                                                      |
| **Contenedores**                                         | Docker multi-stage + Docker Compose                        | Hot-reload en local al editar archivos; imágenes mínimas non-root para AWS                                                                           |
| **Infraestructura (IaC)**                                | AWS CDK (TypeScript) + `aws-cdk-lib/assertions`            | Redes, ALB, ACM/Route 53, ECS Cluster, Service Connect, Fargate, `awslogs`, Auto Scaling y OIDC                                                      |
| **CI/CD**                                                | GitHub Actions + AWS OIDC                                  | Validación en PRs, build/push a ECR de 3 imágenes, deploy y workflow manual para escalar tareas                                                      |
| **Calidad**                                              | ESLint (flat config), Prettier, Vitest, TS `strict`        | Reglas SOLID, pruebas unitarias/integración y validación de IaC                                                                                      |

---

## Comparativa de Entornos

```mermaid
flowchart LR
    subgraph Local["Entorno Local (Docker Compose)"]
        LW["web (React + Vite HMR :5173)"] --> LA["api (NestJS watch :3000)"]
        LA --> LAU["audit (NestJS watch :4000)"]
        LA --> LDB["db (Postgres 16 + pgdata)"]
        LAU --> LDB
    end

    subgraph Dev["AWS dev (Pruebas / Laboratorio)"]
        DALB["ALB HTTPS (app.dev.<domain> / api.dev.<domain>)"]
        DALB --> DW["ECS: web"]
        DALB --> DA["ECS: api (N tasks)"]
        DA -- "Service Connect (audit:4000)" --> DAU["ECS: audit (interno)"]
        DA -- "Service Connect (db:5432)" --> DDB["ECS: db (Postgres + EFS)"]
        DAU -- "Service Connect (db:5432)" --> DDB
        DA -. "awslogs" .-> DCW["CloudWatch Logs Insights"]
        DAU -. "awslogs" .-> DCW
    end

    subgraph Prod["AWS prod (Producción)"]
        PALB["ALB HTTPS (app.<domain> / api.<domain>)"]
        PALB --> PW["ECS: web (>=2 tasks)"]
        PALB --> PA["ECS: api (Auto Scaling)"]
        PA -- "Service Connect (audit:4000)" --> PAU["ECS: audit (Auto Scaling)"]
        PA -- "TCP :5432" --> PDB["RDS PostgreSQL"]
        PAU -- "TCP :5432" --> PDB
        PA -. "awslogs" .-> PCW["CloudWatch Logs Insights"]
        PAU -. "awslogs" .-> PCW
    end
```

---

## Estructura Objetivo del Monorepo

```text
OsEcs/
├── .agents/
│   └── rules/                  # Reglas modulares para Antigravity
├── .cursor/
│   └── rules/                  # Reglas modulares (.mdc) para Cursor
├── .github/
│   └── workflows/              # ci.yml, deploy.yml, scale-tasks.yml (OIDC)
├── apps/
│   ├── api/                    # Microservicio público NestJS + TS + PostgreSQL
│   ├── audit-service/          # Microservicio interno NestJS de auditoría + fallos controlados
│   └── web/                    # Frontend React + Vite + TS + Nginx
├── packages/
│   └── observability/          # Logger JSON estructurado (Pino) + x-correlation-id
├── docs/                       # Recomendaciones y Blueprints paso a paso (00-09)
├── infra/                      # AWS CDK (Stacks, Constructs modulares y tests)
├── AGENTS.md                   # Regla raíz siempre activa para Antigravity
├── docker-compose.dev.yml      # Entorno local obligatorio con hot-reload y BD persistente
├── docker-compose.prod.yml     # Simulación local de imágenes de producción
├── package.json                # Workspaces y scripts globales (lint, test, build)
└── tsconfig.base.json          # Configuración TypeScript strict compartida
```

---

## Índice de Blueprints (Orden de Ejecución)

| Fase   | Documento                                                                                                                    | Objetivo Principal                                                                                                | Criterio de Verificación                                                          | Estado                  |
| :----- | :--------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- | :---------------------- |
| **00** | [00-recomendaciones-y-arquitectura.md](./00-recomendaciones-y-arquitectura.md)                                               | Decisiones de diseño, seguridad, estabilidad, costos, BD y observabilidad `awslogs`                               | Revisión y confirmación de dominio, región y gestor de paquetes                   | `[x] Completado`        |
| **01** | [01-blueprint-monorepo-y-calidad.md](./01-blueprint-monorepo-y-calidad.md)                                                   | Monorepo (`apps/*`, `packages/*`, `infra`), TS `strict`, ESLint, Prettier, Vitest y guía SOLID                    | `lint`, `format:check`, `typecheck` y `test` en verde                             | `[x] Completado`        |
| **02** | [02-blueprint-api-y-bd.md](./02-blueprint-api-y-bd.md)                                                                       | `packages/observability`, `apps/api` y `apps/audit-service` (Service Connect, `correlationId`, fallos y Postgres) | Tests unitarios/HTTP de ambos servicios, lint y graceful shutdown                 | `[x] Completado`        |
| **03** | [03-blueprint-frontend-web.md](./03-blueprint-frontend-web.md)                                                               | Frontend React + config en runtime + monitor de tasks + panel de errores con `correlationId`                      | Tests con Vitest + RTL, build de Vite y lint en verde                             | `[x] Completado`        |
| **04** | [04-blueprint-docker-y-entorno-local.md](./04-blueprint-docker-y-entorno-local.md)                                           | Dockerfiles multi-stage (`api`, `audit`, `web`), `docker-compose.dev.yml` hot-reload y logs JSON correlacionados  | Recarga en caliente; logs JSON compartiendo `correlationId` entre `api` y `audit` | `[x] Completado`        |
| **05** | [05-blueprint-aws-cdk-red-y-ecs.md](./05-blueprint-aws-cdk-red-y-ecs.md)                                                     | Stacks/Constructs CDK: VPC, ALB, ACM, Route 53, Service Connect (`api`, `audit`, `db`), `awslogs` y Auto Scaling  | Tests `aws-cdk-lib/assertions`, `cdk synth` y `cdk diff` sin errores              | `[x] Completado`        |
| **06** | [06-blueprint-github-actions-y-oidc.md](./06-blueprint-github-actions-y-oidc.md)                                             | `GitHubOidcStack` y workflows `ci.yml`, `deploy.yml` (3 imágenes ECR) y `scale-tasks.yml`                         | PR checks en verde; autenticación OIDC sin Access Keys                            | `[x] Completado`        |
| **07** | [07-guia-despliegue-operacion-y-escalado.md](./07-guia-despliegue-operacion-y-escalado.md)                                   | Guía paso a paso en AWS: bootstrap, deploy `dev`/`prod`, escalado y pruebas de caída                              | Subdominios HTTPS operativos, balanceo entre tareas y rollback probado            | `[ ] Pendiente`         |
| **08** | [08-guia-observabilidad-cloudwatch-y-diagnostico-errores.md](./08-guia-observabilidad-cloudwatch-y-diagnostico-errores.md)   | Laboratorio práctico de generación de errores y diagnóstico en CloudWatch Logs Insights (`awslogs`)               | 5 escenarios reproducidos y diagnosticados por `correlationId`                    | `[ ] Pendiente`         |
| **09** | [09-blueprint-endurecimiento-produccion-vpc-nat-rds-proxy.md](./09-blueprint-endurecimiento-produccion-vpc-nat-rds-proxy.md) | Endurecimiento robusto para `prod`: Subnets 3 capas, NATs, VPC Endpoints, RDS Proxy y Multi-AZ                    | Aserciones CDK (subredes aisladas, `DBProxy` TLS, `NAT` y S3 Endpoint)            | `[ ] Futuro / Opcional` |

---

## Regla de Oro por Cada Paso

Antes de dar por terminada cualquier fase de código, debemos ejecutar y verificar:

1. **Formato y Lint**: sin warnings ni errores.
2. **Typecheck**: compilación estricta sin `any` implícitos ni errores de tipos.
3. **Tests**: pruebas unitarias/integración (y aserciones CDK cuando aplique) pasando al 100%.
4. **Build / Smoke Check**: compilación de apps o imágenes Docker verificada localmente.
