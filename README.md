# ecsfargate (OsEcs)

Laboratorio práctico y modular de **2 microservicios cooperantes en NestJS** (`apps/api` y `apps/audit-service`) + frontend obligatorio en **React** (`apps/web`) sobre **AWS ECS Fargate**, **AWS CDK (TypeScript)**, **Docker / Docker Compose**, **GitHub Actions con OIDC**, **PostgreSQL** y observabilidad con **CloudWatch (`awslogs`)**.

## Inicio Rápido en Local

```bash
docker compose -f docker-compose.dev.yml up --build
```

- **Frontend React (HMR):** http://localhost:5173
- **API pública (`tasks-api`):** http://localhost:3000/api/info
- **Microservicio interno (`audit-service`):** http://localhost:4000/ready
- **Ver logs JSON correlacionados:**
  ```bash
  docker compose -f docker-compose.dev.yml logs -f api audit
  ```

## Documentación y Blueprints Paso a Paso

Consulta el índice completo en [docs/README.md](./docs/README.md) para seguir el flujo ordenado (`00` a `09`), incluyendo el despliegue en AWS, escalado de tareas y el laboratorio de errores en CloudWatch Logs Insights.
