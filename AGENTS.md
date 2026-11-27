# AGENTS.md — Reglas del Proyecto OsEcs

Este repositorio implementa **OsEcs**, un laboratorio práctico y modular de **2 microservicios cooperantes en NestJS** (`apps/api` y `apps/audit-service`) más frontend obligatorio en **React** (`apps/web`) sobre **AWS ECS Fargate**, **AWS CDK (TypeScript)**, **Docker / Docker Compose**, **GitHub Actions con OIDC**, **PostgreSQL** (local, en ECS para `dev` y RDS/configurable para `prod`), subdominios estables HTTPS, escalado de tareas y **observabilidad con logs JSON estructurados vía `awslogs` en CloudWatch**.

## Flujo de Trabajo Paso a Paso

- Sigue el orden de los blueprints en `docs/` (`00` hasta `08`; `09` cubre el endurecimiento futuro de producción con subredes en 3 capas, NAT Gateways, VPC Endpoints y RDS Proxy). No implementes fases posteriores antes de verificar la fase en curso.
- Antes de empezar código nuevo, consulta el blueprint correspondiente en `docs/` para respetar contratos, nombres de archivos y criterios de verificación.
- Responde y documenta en **español claro**; escribe código, identificadores, rutas y comandos en **inglés técnico**.

## Principios de Ingeniería (SOLID y Modularidad)

- **Responsabilidad Única y Capas:** separa presentación (rutas HTTP / componentes React), lógica de aplicación, clientes HTTP entre microservicios, acceso a datos y configuración.
- **Inversión de Dependencias y Sustitución:** inyecta interfaces (`TaskRepository`, `AuditClient`, `ReadinessProbe`, `IDatabaseConstruct`) por constructor o props; evita acoplar servicios a `pg.Pool`, `fetch` directo o implementaciones concretas de BD.
- **Cero duplicación:** comparte observabilidad en `packages/observability` y parametriza entornos en `infra/config/environments.ts`.
- **Tipado estricto:** TypeScript en modo `strict`; prohíbe `any` implícitos o silenciamiento injustificado de reglas de lint.

## Observabilidad (`awslogs`) y Diagnóstico

- Usa exclusivamente el logger JSON estructurado de `packages/observability` (prohibido `console.log` en runtime).
- Propaga `x-correlation-id` de punta a punta entre `web`, `apps/api` y `apps/audit-service`, devolviéndolo en respuestas y errores.
- Protege toda simulación de fallos detrás de `ENABLE_FAULT_INJECTION=true` (solo `local` y `dev`; deshabilitado por defecto en `prod`).

## Gates de Calidad Obligatorios

Antes de finalizar cualquier cambio o fase:

1. Verifica formato y lint (`format:check`, `lint`).
2. Verifica tipos (`typecheck`).
3. Ejecuta pruebas relevantes (`test`, incluyendo `aws-cdk-lib/assertions` si modificas `infra/`).
4. Valida el build (`build`, `cdk synth` o `docker compose ... build` según la fase).

## Seguridad y Guardrails AWS

- **Cero credenciales estáticas:** GitHub Actions autentica contra AWS únicamente vía **OIDC** con condición `sub` estricta.
- **Cero secretos en el repo o imágenes Docker:** usa `.env` local (ignorado por Git) y **AWS Secrets Manager** en ECS.
- **Aislamiento de `audit-service` y protección de BD en ECS (`dev`):** `audit-service` es interno (sin ALB público) y nunca escales el servicio `db` sobre EFS a más de 1 tarea (`desiredCount > 1`).
- **Reglas detalladas por área:** consulta `.agents/rules/solid-and-quality.md`, `.agents/rules/app-and-docker.md` y `.agents/rules/aws-cdk-ecs-cicd.md`.
