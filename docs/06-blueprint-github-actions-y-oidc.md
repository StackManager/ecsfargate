# 06 — Blueprint: GitHub Actions y Autenticación Segura con AWS OIDC

**Objetivo:** Automatizar la integración continua, la construcción/publicación de las **3 imágenes Docker (`api`, `audit`, `web`)** en ECR, el despliegue en ECS/CDK y el escalado bajo demanda de tareas desde GitHub Actions usando **OpenID Connect (OIDC)** sin credenciales estáticas de AWS.

---

## 1. Cómo Funciona GitHub Actions + AWS OIDC

```mermaid
sequenceDiagram
    participant GH as "GitHub Actions Runner"
    participant OIDC as "GitHub OIDC Provider"
    participant STS as "AWS STS"
    participant AWS as "ECR / ECS / CloudFormation"

    GH->>OIDC: Solicita JWT firmado (claims: repo, ref, environment)
    OIDC-->>GH: Entrega JWT efímero
    GH->>STS: AssumeRoleWithWebIdentity(RoleArn, JWT)
    STS->>STS: Valida firma y condición sub (repo + env/branch)
    STS-->>GH: Credenciales temporales (15-60 min)
    GH->>AWS: Push 3 imágenes ECR / CDK Deploy / Update ECS Service
```

---

## 2. `GitHubOidcStack` (CDK)

Stack en `infra/lib/stacks/GitHubOidcStack.ts`:

1. **`OpenIdConnectProvider`** (`https://token.actions.githubusercontent.com`, `clientIds: ['sts.amazonaws.com']`).
2. **`Role` de despliegue** con Trust Policy restringida al claim `sub`:
   - `repo:<OWNER>/<REPO>:environment:dev`
   - `repo:<OWNER>/<REPO>:environment:prod`
   - `repo:<OWNER>/<REPO>:ref:refs/heads/main`
3. **Permisos:** ECR push a `osecs-api`, `osecs-audit` y `osecs-web`; ECS describe/update; `sts:AssumeRole` sobre roles `cdk-hnb659fds-*`.

---

## 3. Los Tres Workflows de GitHub Actions

### Workflow 1: `.github/workflows/ci.yml` (Pull Requests y `main`, sin AWS)

1. `npm ci`
2. `npm run format:check`
3. `npm run lint`
4. `npm run typecheck`
5. `npm run test` (incluye `packages/observability`, `apps/api`, `apps/audit-service`, `apps/web` y `infra`)
6. `docker build` (`target: prod`) de validación para las 3 imágenes: `apps/api/Dockerfile`, `apps/audit-service/Dockerfile` y `apps/web/Dockerfile`.

### Workflow 2: `.github/workflows/deploy.yml` (`push` a `main` -> `dev`; manual -> `prod`)

Requiere `permissions: { id-token: write, contents: read }`:

1. `aws-actions/configure-aws-credentials@v4` vía OIDC (`role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}`).
2. `aws-actions/amazon-ecr-login@v2`.
3. Build & Push paralelo o secuencial con tag inmutable `${{ github.sha }}`:
   - `osecs-api`
   - `osecs-audit`
   - `osecs-web`
4. `npx cdk deploy --all --require-approval never -c env=${{ inputs.env }} -c imageTag=${{ github.sha }}`.
5. `aws ecs wait services-stable` para `api`, `audit` y `web`.
6. Smoke tests HTTPS contra `https://api...` (`/health`, `/ready`) y `https://app...` (`/health`).

### Workflow 3: `.github/workflows/scale-tasks.yml` (`workflow_dispatch`)

Permite **subir o bajar disponibilidad** de cualquiera de los servicios:

- Inputs:
  - `environment`: `dev` | `prod`
  - `service`: `api` | `audit` | `web` | `db` | `all`
  - `desired_count`: entero `0..10`
- **Guardrail de BD:** si `service == 'db'` y `desired_count > 1`, el workflow falla intencionalmente antes de llamar a AWS para proteger PostgreSQL en EFS.

---

## 4. Variables y Entornos en GitHub

En **GitHub -> Settings -> Environments**:

- `dev`: despliegue automático tras merge a `main`.
- `prod`: con **Required reviewers** (aprobación manual).

Variables requeridas:

- `AWS_REGION`
- `AWS_DEPLOY_ROLE_ARN`
- `DOMAIN_NAME`

---

## 5. Checklist de Verificación de la Fase 06

- [ ] `ci.yml` valida lint, tests y build Docker de las 3 imágenes sin acceso a AWS.
- [ ] `GitHubOidcStack` pasa pruebas `aws-cdk-lib/assertions` (trust policy estricta).
- [ ] `deploy.yml` publica `osecs-api`, `osecs-audit` y `osecs-web` vía OIDC sin Access Keys.
- [ ] `scale-tasks.yml` permite escalar `api`, `audit` y `web`, y bloquea `db > 1`.
