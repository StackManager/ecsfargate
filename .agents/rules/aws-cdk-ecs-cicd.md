# Reglas AWS CDK, ECS Fargate, CloudWatch `awslogs` y GitHub Actions OIDC

## Infraestructura AWS CDK (`infra/`)

- Modela la arquitectura con constructs pequeños y composables:
  - `NetworkStack`: VPC, subredes, Security Groups, ECS Cluster y namespace de **ECS Service Connect**.
  - `EdgeAlbConstruct`: Route 53 Hosted Zone lookup, ACM con validación DNS, ALB único por entorno, redirección HTTP `:80 -> :443`, Host-based routing (`app.*` para `web`, `api.*` para `api`) y registros Alias. **`audit-service` nunca se expone en el ALB.**
  - `IDatabaseConstruct`: abstracción común para `EcsPostgresConstruct` (`dev`: ECS Fargate + EFS cifrado + Service Connect `db:5432`) y `RdsPostgresConstruct` (`prod`: RDS PostgreSQL).
  - `FargateAppServiceConstruct`: ECR con lifecycle policy, Task Definition, **logging explícito con `ecs.LogDrivers.awsLogs`**, Fargate Service, Deployment Circuit Breaker (`rollback: true`), Service Connect y Application Auto Scaling.
- **Observabilidad `awslogs` en CDK:**
  - Crea `LogGroup` dedicados (`/osecs/<env>/api`, `/osecs/<env>/audit`, `/osecs/<env>/web` y `/osecs/<env>/db`) con retención configurada (`7` días `dev`, `14` días `prod`).
  - Configura `ecs.LogDrivers.awsLogs` explícitamente en cada contenedor y añade aserciones CDK que verifiquen `LogDriver: 'awslogs'`, retención y aislamiento de `audit-service`.
- **Aislamiento y Protección de BD en ECS (`dev`):**
  - Security Group de `audit-service` acepta `:4000` solo desde el SG de `api`; SG de BD acepta `:5432` solo desde `api` y `audit-service`.
  - Fija `desiredCount` máximo de `db` en `1`, `minHealthyPercent: 0` y `maxHealthyPercent: 100`.
- **Control de costos:** tags `Project=OsEcs` y `Environment`, retención de logs acotada y `natGateways` parametrizable para `dev`.

## CI/CD con GitHub Actions y OIDC (`.github/workflows/`)

- Usa exclusivamente **OIDC** (`id-token: write`, `aws-actions/configure-aws-credentials` con `role-to-assume`) y Trust Policy restringida al repo y entornos (`dev`, `prod`).
- Workflows: `ci.yml` (validación + build Docker de las 3 imágenes `api`, `audit`, `web`), `deploy.yml` (push 3 imágenes ECR + CDK + smoke tests HTTPS) y `scale-tasks.yml` (`workflow_dispatch` sobre `api | audit | web | db | all`, bloqueando `db > 1`).
