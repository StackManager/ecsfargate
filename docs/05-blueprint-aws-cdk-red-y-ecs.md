# 05 — Blueprint: Infraestructura AWS CDK (Red, ALB, ECS, Service Connect, `awslogs` y Escalado)

**Objetivo:** Diseñar e implementar la infraestructura como código (`infra/`) con **AWS CDK (TypeScript)** para desplegar **2 microservicios cooperantes** (`api` público y `audit` interno), el frontend `web`, la base de datos (`dev` en ECS+EFS, `prod` en RDS), **CloudWatch `awslogs`** con Log Groups dedicados y **Application Auto Scaling**.

---

## 1. Diagrama de Arquitectura AWS (`dev` vs `prod`)

```mermaid
flowchart TB
    Internet["Internet HTTPS :443 / HTTP :80"] --> R53["Route 53 Hosted Zone"]
    R53 --> ACM["ACM Certificate (DNS Validated)"]
    R53 --> ALB["Application Load Balancer"]

    ALB -- "Host: app(.dev).domain -> :8080" --> WebSvc["ECS Service: web"]
    ALB -- "Host: api(.dev).domain -> :3000" --> ApiSvc["ECS Service: api"]

    subgraph SC["ECS Cluster + Service Connect Namespace"]
        WebSvc
        ApiSvc
        AuditSvc["ECS Service: audit (interno, :4000)"]
        DbEcs["ECS Service: db (Postgres + EFS) [dev]"]
    end

    ApiSvc -- "Service Connect audit:4000" --> AuditSvc
    ApiSvc -- "Service Connect db:5432" --> DbEcs
    AuditSvc -- "Service Connect db:5432" --> DbEcs
    ApiSvc -. "VPC Private :5432 [prod]" .-> DbRds["RDS PostgreSQL [prod]"]
    ApiSvc -. "awslogs" .-> CW["CloudWatch Logs (/osecs/env/*)"]
    AuditSvc -. "awslogs" .-> CW
    WebSvc -. "awslogs" .-> CW
```

---

## 2. Estructura Modular de `infra/`

```text
infra/
├── bin/
│   └── app.ts                                 # Punto de entrada CDK (lee env: dev | prod)
├── config/
│   └── environments.ts                        # Tipado estricto de config por entorno
├── lib/
│   ├── constructs/
│   │   ├── IDatabaseConstruct.ts              # Interfaz DIP común para BD
│   │   ├── EcsPostgresConstruct.ts            # Postgres en ECS Fargate + EFS + Service Connect + awslogs
│   │   ├── RdsPostgresConstruct.ts            # RDS PostgreSQL gestionado
│   │   ├── EdgeAlbConstruct.ts                # Route 53 + ACM + ALB + Listener Rules (web y api)
│   │   └── FargateAppServiceConstruct.ts      # ECR + TaskDef + awslogs + Service + CircuitBreaker + Scaling
│   └── stacks/
│       ├── GitHubOidcStack.ts                 # Provider OIDC + Role de Deploy (Blueprint 06)
│       ├── NetworkStack.ts                    # VPC, Subnets, ECS Cluster, Namespace Service Connect
│       └── WorkloadStack.ts                   # Une EdgeAlb + Database + AuditService + ApiService + WebService
├── test/
│   ├── network-stack.test.ts                  # Aserciones CDK
│   └── workload-stack.test.ts                 # Aserciones de ALB, ECS, awslogs, Service Connect, SGs y DB
├── cdk.json
├── package.json
└── tsconfig.json
```

---

## 3. Configuración Parametrizable (`environments.ts`)

| Parámetro                               | `dev` (Pruebas / Lab)                    | `prod` (Producción)                                                                                                            |
| :-------------------------------------- | :--------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| `envName`                               | `'dev'`                                  | `'prod'`                                                                                                                       |
| `webDomain`                             | `app.dev.<domain>`                       | `app.<domain>`                                                                                                                 |
| `apiDomain`                             | `api.dev.<domain>`                       | `api.<domain>`                                                                                                                 |
| `natGateways`                           | `0` (subred pública lab) o `1` (privada) | `1` o `2` (subredes privadas; ver [Blueprint 09](./09-blueprint-endurecimiento-produccion-vpc-nat-rds-proxy.md))               |
| `dbStrategy`                            | `'ecs-efs'`                              | `'rds'` (configurable; soporta `useRdsProxy` en [Blueprint 09](./09-blueprint-endurecimiento-produccion-vpc-nat-rds-proxy.md)) |
| `apiDesiredCount` / `auditDesiredCount` | `1` / `1` (escalables `0..6`)            | `2` / `2`                                                                                                                      |
| `webDesiredCount`                       | `1`                                      | `2`                                                                                                                            |
| `enableFaultInjection`                  | `true`                                   | `false`                                                                                                                        |
| `logRetentionDays`                      | `7`                                      | `14`                                                                                                                           |

---

## 4. Detalles Críticos de cada Construct

### A. `EdgeAlbConstruct` (Subdominios Estables + HTTPS)

- Registra en el ALB **únicamente** `web` (`app(.dev).<domain>`) y `api` (`api(.dev).<domain>`).
- **`audit-service` NO tiene Target Group ni regla en el ALB**; queda aislado dentro de la VPC y accesible solo vía Service Connect (`http://audit:4000`).
- Listener `:80` redirige `301` a `:443`; `:443` enruta por `HostHeader`.

### B. `FargateAppServiceConstruct` + Configuración Explícita de `awslogs`

Cada servicio (`web`, `api`, `audit`) instancia este construct parametrizado (código único sin duplicación):

- **CloudWatch Log Group dedicado:**
  - `/osecs/<env>/api`, `/osecs/<env>/audit`, `/osecs/<env>/web` (y `/osecs/<env>/db` en `EcsPostgresConstruct`).
  - Retención configurada por entorno (`RetentionDays.ONE_WEEK` en `dev`, `TWO_WEEKS` en `prod`).
  - `removalPolicy`: `DESTROY` en `dev` para limpieza limpia, `RETAIN` en `prod`.
- **Log Driver `awslogs` en la definición del contenedor:**
  ```typescript
  logging: ecs.LogDrivers.awsLogs({
    logGroup,
    streamPrefix: props.serviceName, // ej. "api", "audit"
  });
  ```
- **Metric Filter opcional (recomendado):** filtro sobre `/osecs/<env>/api` y `/osecs/<env>/audit` buscando `{ $.level = "error" }` para exponer una métrica de errores en CloudWatch y disparar alarma si hay picos.
- **Modo interno vs público (`attachToAlb`):**
  - `api` y `web`: con `TargetGroup` del ALB y `deregistrationDelay: 15s`.
  - `audit`: sin ALB (`attachToAlb: false`), con **Service Connect** (`portMapping` nombre `'http'`, puerto `4000`, `dnsName: 'audit'`) y Security Group que solo acepta TCP `4000` desde el SG de `api`.
- **Resiliencia y Escalado:**
  - `circuitBreaker: { enable: true, rollback: true }`.
  - `ApplicationAutoScaling` por CPU (`70%`) y Memoria (`75%`), además de escalado manual vía CLI o GitHub Actions.

### C. `EcsPostgresConstruct` (BD en ECS para `dev`)

- Amazon EFS cifrado + Access Point + `desiredCount <= 1` (`minHealthyPercent: 0, maxHealthyPercent: 100`).
- Service Connect con `dnsName: 'db'` en puerto `5432`.
- Security Group permite TCP `5432` **exclusivamente** desde los Security Groups de `api` y `audit`.

---

## 5. Pruebas de Infraestructura con CDK Assertions

Antes de desplegar en AWS, validaremos con `aws-cdk-lib/assertions`:

- Existen exactamente 1 ALB, 2 registros Route 53 (`app.*`, `api.*`) y redirección HTTP -> HTTPS.
- `audit-service` **no** tiene `AWS::ElasticLoadBalancingV2::TargetGroup` ni regla en el ALB.
- Todos los Task Definitions usan `LogDriver: 'awslogs'` apuntando a `AWS::Logs::LogGroup` con `RetentionInDays` configurada (`7` en `dev`, `14` en `prod`).
- El Security Group de BD no permite `0.0.0.0/0` en `:5432`.
- `api`, `audit` y `web` tienen `DeploymentCircuitBreaker` (`Rollback: true`) y `ScalableTarget`.

---

## 6. Checklist de Verificación de la Fase 05

- [ ] `npm run lint -w infra` y `npm run typecheck -w infra` sin errores.
- [ ] `npm run test -w infra` pasa todas las aserciones CDK para `dev` y `prod`.
- [ ] `npx cdk synth -c env=dev` y `npx cdk synth -c env=prod` generan plantillas CloudFormation válidas.
