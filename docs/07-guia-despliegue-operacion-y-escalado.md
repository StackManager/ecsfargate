# 07 — Guía Paso a Paso: Despliegue en AWS, Operación y Pruebas de Escalado

**Objetivo:** Ejecutar paso a paso el despliegue de **OsEcs** en tu cuenta real de AWS, validar los subdominios HTTPS, probar el escalado de tareas en ambos microservicios (`api` y `audit`), verificar resiliencia ante caídas y pausar o destruir recursos para controlar costos.

---

## Paso 0 — Prerrequisitos en tu Cuenta AWS y Máquina Local

1. **Herramientas locales:** Node.js 22 LTS, Docker Desktop, Git, AWS CLI v2, AWS CDK CLI.
2. **Sesión AWS CLI inicial** (solo bootstrap; luego CI/CD usará OIDC):
   ```bash
   aws sts get-caller-identity
   ```
3. **Presupuesto de seguridad (AWS Budgets):** crea una alerta mensual (ej. USD 15) en AWS Billing antes del primer despliegue.
4. **Dominio en Route 53:** confirma tu Hosted Zone pública para `<tu-dominio>`.

---

## Paso 1 — Bootstrap Inicial de CDK (Una Sola Vez por Cuenta/Región)

```bash
cd infra
npx cdk bootstrap aws://<TU_ACCOUNT_ID>/<TU_REGION>
```

---

## Paso 2 — Desplegar el Stack de OIDC (`GitHubOidcStack`)

```bash
npx cdk diff OsecsGitHubOidcStack -c githubOwner=<TU_USER> -c githubRepo=<TU_REPO>
npx cdk deploy OsecsGitHubOidcStack -c githubOwner=<TU_USER> -c githubRepo=<TU_REPO>
```

Copia el Output `DeployRoleArn` a las variables de GitHub (`AWS_DEPLOY_ROLE_ARN`).

---

## Paso 3 — Primer Despliegue del Entorno `dev` (Con BD en ECS y 2 Microservicios)

Ejecuta el workflow `deploy.yml` en `dev` (o despliega por etapas desde local):

- Construye y publica `osecs-api`, `osecs-audit` y `osecs-web` en ECR.
- Despliega `NetworkStack` y `WorkloadStack` creando VPC, ALB, Certificado ACM (validado por DNS en 2–5 min), EFS + servicio `db`, servicio interno `audit`, servicio `api`, servicio `web`, Log Groups en CloudWatch (`/osecs/dev/*`) y registros DNS `app.dev.<tu-dominio>` / `api.dev.<tu-dominio>`.

---

## Paso 4 — Verificación End-to-End en `dev`

1. **Verificar salud y redirección HTTPS:**
   ```bash
   curl -i https://api.dev.<tu-dominio>/health
   curl -i https://api.dev.<tu-dominio>/ready
   curl -s https://api.dev.<tu-dominio>/api/info
   curl -I http://api.dev.<tu-dominio>/health
   ```
2. **Verificar flujo completo entre los 2 microservicios desde la UI:**
   - Abre `https://app.dev.<tu-dominio>`, crea una tarea y comprueba que responde `201` (eso valida `web -> ALB -> api -> audit -> db` y `api -> db`).
   - Recarga la página para confirmar persistencia en PostgreSQL sobre EFS.

---

## Paso 5 — Pruebas Prácticas de Escalado y Estabilidad

### Prueba A: Escalar tareas hacia arriba (`api` y `audit`)

**Vía GitHub Actions:** ejecuta `scale-tasks.yml` o vía AWS CLI:

```bash
aws ecs update-service --cluster osecs-dev-cluster --service osecs-dev-api --desired-count 3
aws ecs update-service --cluster osecs-dev-cluster --service osecs-dev-audit --desired-count 2
aws ecs wait services-stable --cluster osecs-dev-cluster --services osecs-dev-api osecs-dev-audit
```

Haz varias peticiones a `https://api.dev.<tu-dominio>/api/info` (o usa el botón de la UI) para observar cómo cambia el `hostname` entre las 3 tareas `api`, mientras Service Connect balancea las llamadas internas hacia las 2 tareas `audit`.

### Prueba B: Simular caída de una tarea (Self-Healing)

```bash
aws ecs list-tasks --cluster osecs-dev-cluster --service-name osecs-dev-audit
aws ecs stop-task --cluster osecs-dev-cluster --task <TASK_ARN> --reason "Chaos test"
```

Observa en ECS cómo Service Connect deja de enrutar a la tarea detenida y ECS levanta un reemplazo automáticamente.

### Prueba C: Escalar hacia abajo y probar Circuit Breaker

```bash
aws ecs update-service --cluster osecs-dev-cluster --service osecs-dev-api --desired-count 1
aws ecs update-service --cluster osecs-dev-cluster --service osecs-dev-audit --desired-count 1
```

_(Si un despliegue falla `/ready` o `/health`, el Deployment Circuit Breaker revierte a la revisión estable anterior)._

---

## Paso 6 — Laboratorio de Errores y Diagnóstico en CloudWatch

Con el entorno `dev` operativo, pasa al **[Blueprint 08 — Observabilidad con CloudWatch (`awslogs`) y Diagnóstico de Errores](./08-guia-observabilidad-cloudwatch-y-diagnostico-errores.md)** para generar fallos controlados y localizar la causa raíz exacta mediante logs estructurados JSON.

---

## Paso 7 — Despliegue a `prod` (`app.<tu-dominio>` y `api.<tu-dominio>`)

1. Configura aprobación manual en el GitHub Environment `prod`.
2. Lanza `deploy.yml` con `env: prod` (`ENABLE_FAULT_INJECTION=false`, RDS PostgreSQL, `desiredCount >= 2`).
3. Aprueba el despliegue y valida `https://app.<tu-dominio>` y `https://api.<tu-dominio>/ready`.

---

## Paso 8 — Pausar Laboratorio o Destruir Todo

### Pausar entre sesiones (cómputo Fargate a `$0`):

```bash
for svc in osecs-dev-web osecs-dev-api osecs-dev-audit osecs-dev-db; do
  aws ecs update-service --cluster osecs-dev-cluster --service "$svc" --desired-count 0
done
```

### Limpieza total de infraestructura:

```bash
cd infra
npx cdk destroy --all -c env=dev
npx cdk destroy --all -c env=prod
```
