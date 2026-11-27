# 01 — Blueprint: Monorepo, Tooling de Calidad y Guía SOLID

**Objetivo:** Preparar la base del monorepo **OsEcs** (`apps/api`, `apps/audit-service`, `apps/web`, `packages/observability` e `infra`) con configuración compartida de TypeScript en modo estricto, linting, formateo y testing antes de crear los microservicios y la infraestructura.

---

## 1. Alcance de esta Fase

Al terminar este blueprint tendremos:

- Estructura de workspaces (`apps/*`, `packages/*`, `infra`).
- `package.json` raíz con scripts unificados para todo el proyecto.
- `tsconfig.base.json` con reglas estrictas de TypeScript (CommonJS para compatibilidad directa entre **NestJS**, `packages/observability` y **AWS CDK**, mientras `apps/web` sobrescribe a `ESNext` + `react-jsx` para **React + Vite**).
- En los microservicios **NestJS** (`apps/api`, `apps/audit-service`), `tsconfig.json` habilita `"experimentalDecorators": true` y `"emitDecoratorMetadata": true`.
- ESLint (flat config `eslint.config.mjs`) con regla que prohíbe `console.log` en código runtime de los microservicios (obligando a usar el logger JSON estructurado).
- Prettier y Vitest listos para pruebas unitarias y de integración.
- `.editorconfig` y `.gitignore` completos (excluyendo `.env`, `cdk.out`, `dist`, `coverage`, `node_modules`).

---

## 2. Scripts Globales Recomendados (`package.json` raíz)

Usando workspaces (`npm` workspaces o `pnpm`):

```json
{
  "name": "osecs",
  "private": true,
  "workspaces": ["apps/*", "packages/*", "infra"],
  "scripts": {
    "lint": "eslint .",
    "format": "prettier --write .",
    "format:check": "prettier --check .",
    "typecheck": "npm run --workspaces --if-present typecheck",
    "test": "npm run --workspaces --if-present test",
    "build": "npm run --workspaces --if-present build"
  }
}
```

---

## 3. Configuración TypeScript Estricta (`tsconfig.base.json`)

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true
  }
}
```

---

## 4. Principios SOLID y Cero Duplicación Aplicados a OsEcs

### S — Single Responsibility Principle (Responsabilidad Única)

- **Mal:** Un `@Controller()` de NestJS que valida DTOs manualmente, ejecuta SQL directo, llama por `fetch` a otro microservicio y formatea logs a mano.
- **Bien en OsEcs:**
  - `presentation/controllers/tasks.controller.ts`: solo decoradores HTTP (`@Get`, `@Post`), validación vía `ZodValidationPipe` y delegación al servicio.
  - `application/task.service.ts`: `@Injectable()` que solo coordina casos de uso (`repo` + `auditClient`).
  - `infrastructure/postgres-task.repository.ts`: solo SQL y mapeo de filas.
  - `infrastructure/http-audit.client.ts`: solo comunicación HTTP hacia `audit-service` con timeout y `x-correlation-id`.

### O — Open/Closed Principle (Abierto/Cerrado)

- **Bien en OsEcs:** La configuración de entornos en CDK (`infra/config/environments.ts`) permite añadir entornos o cambiar `dbStrategy` (`'ecs-efs'` vs `'rds'`) sin modificar la lógica interna de los constructs. De igual modo, los escenarios de fallo simulado usan un mapa declarativo en lugar de cascadas de `if/else`.

### L — Liskov Substitution Principle (Sustitución de Liskov)

- **Bien en OsEcs:** `PostgresTaskRepository` e `InMemoryTaskRepository` implementan `TaskRepository`. Ambas cumplen exactamente el mismo contrato (`findById(id)` devuelve `Task | null`), haciendo que los unit tests sean fieles al comportamiento real.

### I — Interface Segregation Principle (Segregación de Interfaces)

- **Bien en OsEcs:** Interfaces pequeñas por capacidad:

```typescript
export interface ReadinessProbe {
  ping(): Promise<void>;
}

export interface AuditClient {
  recordTaskEvent(input: AuditEventInput, correlationId: string): Promise<void>;
}

export interface TaskRepository {
  list(): Promise<Task[]>;
  findById(id: string): Promise<Task | null>;
  create(input: CreateTaskInput): Promise<Task>;
  toggleDone(id: string): Promise<Task | null>;
  delete(id: string): Promise<boolean>;
}
```

### D — Dependency Inversion Principle (Inversión de Dependencias) y DRY

- **Bien en OsEcs:**
  - `packages/observability` centraliza la fábrica del logger JSON estructurado y el manejo de `x-correlation-id` (**cero duplicación** entre `api` y `audit-service`).
  - `TaskService` recibe interfaces por constructor usando tokens de inyección de **NestJS** (`@Inject(TASK_REPOSITORY)`, `@Inject(AUDIT_CLIENT)`); nunca importa `pg` ni `fetch` directamente.
  - `WorkloadStack` en CDK recibe `IDatabaseConstruct`, desacoplado de si por debajo usa ECS+EFS o RDS.

---

## 5. Pasos de Ejecución (Cuando Implementemos esta Fase)

1. Crear `.gitignore`, `.editorconfig` y `.prettierrc`.
2. Inicializar `package.json` raíz y `tsconfig.base.json`.
3. Configurar `eslint.config.mjs` con reglas estrictas para TypeScript (sin `any`, prohibiendo `no-console` en `apps/api` y `apps/audit-service`).
4. Crear esqueletos mínimos de `packages/observability`, `apps/api`, `apps/audit-service`, `apps/web` e `infra` (cada uno con su `package.json`, `typecheck`, `test` y `build`).
5. Agregar un test smoke inicial con Vitest para verificar el runner en el monorepo.

---

## 6. Checklist de Verificación de la Fase 01

- [ ] `npm run format:check` termina con código `0`.
- [ ] `npm run lint` termina con código `0` y sin warnings.
- [ ] `npm run typecheck` valida todos los workspaces (`apps/*`, `packages/*`, `infra`) sin errores.
- [ ] `npm run test` ejecuta Vitest correctamente.
- [ ] `.env` y artefactos generados (`dist`, `cdk.out`) están ignorados en `.gitignore`.
