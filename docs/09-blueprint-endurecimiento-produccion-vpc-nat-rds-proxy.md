# 09 — Blueprint (Futuro / Producción Robusta): Subnets en 3 Capas, NAT Gateways, VPC Endpoints y RDS Proxy

**Objetivo:** Cuando quieras llevar **OsEcs** de un laboratorio económico (`dev`) a una arquitectura de **producción robusta y de alta disponibilidad**, este blueprint detalla cómo configurar subredes en 3 capas (`PUBLIC`, `PRIVATE_WITH_EGRESS`, `PRIVATE_ISOLATED`), **NAT Gateways** por Availability Zone, **VPC Endpoints**, **Amazon RDS Proxy** (sin tocar código de `apps/api` ni `apps/audit-service`) y endurecimiento adicional (Multi-AZ, WAF, KMS, alarmas y desacoplamiento asíncrono futuro).

---

## 1. Arquitectura de Red en 3 Capas (2 Availability Zones)

```mermaid
flowchart TB
    Internet["Internet HTTPS :443"] --> WAF["AWS WAF + Route 53"]
    WAF --> ALB["ALB (Subredes PUBLIC - AZ A y AZ B)"]

    subgraph VPC["VPC OsEcs (2 AZs)"]
        subgraph Pub["Tier 1: PUBLIC Subnets"]
            ALB
            NAT["NAT Gateways (1 por AZ)"]
        end

        subgraph PrivApp["Tier 2: PRIVATE_WITH_EGRESS (assignPublicIp: false)"]
            Web["ECS: web (AZ A / B)"]
            Api["ECS: api (AZ A / B)"]
            Audit["ECS: audit-service (AZ A / B)"]
        end

        subgraph PrivIso["Tier 3: PRIVATE_ISOLATED (Sin ruta a Internet)"]
            Proxy["Amazon RDS Proxy (:5432, TLS)"]
            RDS["RDS PostgreSQL Multi-AZ (Primary + Standby)"]
        end

        VPCE["S3 Gateway Endpoint + Interface Endpoints (ECR / Logs / Secrets)"]
    end

    ALB --> Web
    ALB --> Api
    Api -- "Service Connect audit:4000" --> Audit
    Api -- "TCP :5432 + TLS" --> Proxy
    Audit -- "TCP :5432 + TLS" --> Proxy
    Proxy --> RDS
    PrivApp -. "Tráfico AWS privado" .-> VPCE
    PrivApp -. "Salida a Internet" .-> NAT
```

### Por qué separar la VPC en 3 Tiers de Subredes

| Tier (`ec2.SubnetType`)   | Qué vive aquí                              | Acceso a Internet                                   | Propósito de Seguridad                                            |
| :------------------------ | :----------------------------------------- | :-------------------------------------------------- | :---------------------------------------------------------------- |
| **`PUBLIC`**              | ALB y NAT Gateways                         | Entrada/Salida vía Internet Gateway (IGW)           | Único punto expuesto al exterior                                  |
| **`PRIVATE_WITH_EGRESS`** | Tareas ECS Fargate (`web`, `api`, `audit`) | Solo **salida** vía NAT Gateway (cero IPs públicas) | Nadie desde Internet puede alcanzar directamente un contenedor    |
| **`PRIVATE_ISOLATED`**    | **RDS Proxy** y **RDS PostgreSQL**         | **Cero ruta** a Internet (`IGW` ni `NAT`)           | Aislamiento total de los datos; accesible únicamente desde la VPC |

---

## 2. NAT Gateways (`NATs`) y VPC Endpoints

### Estrategia de NAT Gateways según Madurez

| Configuración                 | Costo Aprox. (NATs)   | Tolerancia a Fallos                                           | Cuándo elegirla                                          |
| :---------------------------- | :-------------------- | :------------------------------------------------------------ | :------------------------------------------------------- |
| `natGateways: 0`              | `$0/mes`              | N/A (subredes públicas de lab)                                | **Solo `dev` / prácticas** con Security Groups estrictos |
| `natGateways: 1`              | `~USD 32/mes` + datos | Si cae la AZ del NAT, las tareas de la otra AZ pierden salida | **`prod` económico** o staging privado                   |
| `natGateways: 2` (`1 por AZ`) | `~USD 64/mes` + datos | **Alta disponibilidad real:** cada AZ usa su propio NAT local | **`prod` robusto** sin dependencia cross-AZ              |

### VPC Endpoints (Menos tráfico por NAT + Mayor seguridad)

1. **S3 Gateway Endpoint (`GatewayVpcEndpointAwsService.S3`):**
   - **Gratuito** en AWS.
   - Evita que la descarga de capas pesadas de imágenes Docker desde ECR (que internamente residen en S3) pase y cobre procesamiento por el NAT Gateway.
2. **Interface Endpoints (AWS PrivateLink) opcionales (`ecr.api`, `ecr.dkr`, `logs`, `secretsmanager`):**
   - Mantienen 100% del tráfico de imágenes, logs `awslogs` y secretos dentro de la red privada de AWS.
   - **Nota de costo:** cada Interface Endpoint cuesta ~USD 7.2/mes por AZ + tráfico; evalúa activarlos en `prod` estricto (`enableVpcEndpoints: true` en `environments.ts`).

### Ejemplo CDK (`NetworkStack` robusto)

```typescript
const vpc = new ec2.Vpc(this, 'OsEcsVpc', {
  maxAzs: 2,
  natGateways: envConfig.natGateways, // 1 o 2 en prod
  subnetConfiguration: [
    { name: 'public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
    { name: 'app-private', subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
    { name: 'db-isolated', subnetType: ec2.SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
  ],
});

// Siempre recomendado cuando hay subredes privadas: es gratuito y ahorra costos de NAT al bajar imágenes ECR
vpc.addGatewayEndpoint('S3Endpoint', {
  service: ec2.GatewayVpcEndpointAwsService.S3,
});
```

---

## 3. Amazon RDS Proxy (Pooling, Escalado y Failover Rápido)

Cuando escalas `apps/api` y `apps/audit-service` en ECS Fargate a muchas tareas (ej. 10 o 20 contenedores), cada tarea abre su propio `pg.Pool`. Conectar todo directo a RDS puede agotar `max_connections` o dejar conexiones colgadas durante un failover Multi-AZ.

### Ventajas Clave de RDS Proxy con ECS Fargate

1. **Multiplexado y Pooling centralizado:** miles de conexiones de aplicación se multiplexan sobre un pool controlado hacia PostgreSQL.
2. **Failover hasta ~66% más rápido:** si el primario RDS falla en Multi-AZ, RDS Proxy mantiene las conexiones entrantes en cola y las redirige al nuevo primario sin cascadas masivas de errores.
3. **TLS obligatorio (`requireTLS: true`) y auth con Secrets Manager:** cifra todo el tráfico entre los contenedores ECS y el proxy sin gestión manual de certificados.

### Integración SOLID (Sin Cambiar `apps/api` ni `apps/audit-service`)

Gracias a nuestro Principio de Inversión de Dependencias (`IDatabaseConstruct` en CDK), `RdsPostgresConstruct` solo añade la opción `useRdsProxy: true` en `infra/config/environments.ts`:

- `IDatabaseConstruct.endpoint` pasa a devolver **`proxy.endpoint`** en lugar de `dbInstance.dbInstanceEndpointAddress`.
- Cadena estricta de Security Groups:
  - `SG(api)` y `SG(audit)` -> TCP `5432` -> **`SG(rdsProxy)`**
  - **`SG(rdsProxy)`** -> TCP `5432` -> **`SG(rdsInstance)`**

### Ejemplo CDK (`RdsPostgresConstruct` con RDS Proxy)

```typescript
const proxy = new rds.DatabaseProxy(this, 'PostgresProxy', {
  proxyTarget: rds.ProxyTarget.fromInstance(dbInstance),
  secrets: [dbSecret],
  vpc,
  vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
  securityGroups: [proxySecurityGroup],
  requireTLS: true,
  idleClientTimeout: cdk.Duration.minutes(30),
  maxConnectionsPercent: 90,
});

// En apps/api y apps/audit-service se inyecta DB_HOST = proxy.endpoint y DB_SSL = "true"
```

---

## 4. Pilares Adicionales para Producción Robusta

1. **RDS Multi-AZ + Protección y Cifrado:**
   - `multiAz: true`, `storageEncrypted: true` (KMS), `backupRetention: Duration.days(7)` y `deletionProtection: true`.
2. **AWS WAF sobre el ALB:**
   - Reglas administradas (`AWSManagedRulesCommonRuleSet`) + Rate Limiting por IP para proteger `api.<domain>` y `app.<domain>`.
3. **Alarmas en CloudWatch + SNS:**
   - Alarma si `HTTPCode_ELB_5XX_Count` del ALB > umbral.
   - Alarma sobre el Metric Filter `{ $.level = "error" }` en `/osecs/prod/api` y `/osecs/prod/audit`.
   - Alarma en RDS Proxy (`DatabaseConnectionsCurrentlyInUse` o fallos de conexión al backend).
4. **Nota de Evolución Futura (Desacoplamiento Asíncrono: SQS / EventBridge o NATS):**
   - Hoy `apps/api` llama síncronamente por HTTP (`Service Connect`) a `apps/audit-service`.
   - En un paso futuro aún más resiliente, puedes sustituir `HttpAuditClient` por un adaptador que publique eventos en **Amazon SQS / EventBridge** (o **NATS** si buscas mensajería de baja latencia/streaming en contenedores) implementando exactamente la misma interfaz `AuditClient` sin cambiar `TaskService`.

---

## 5. Comparativa de Madurez y Costos Estimados

| Capacidad         | `dev` (Lab Inicial)                             | `prod` Económico             | `prod` Robusto (Blueprint 09)                    |
| :---------------- | :---------------------------------------------- | :--------------------------- | :----------------------------------------------- |
| **Subredes**      | Públicas (`natGateways: 0`)                     | 2–3 tiers (`natGateways: 1`) | 3 tiers en 2 AZ (`natGateways: 2` + S3 Endpoint) |
| **Base de datos** | PostgreSQL en ECS + EFS                         | RDS Single-AZ                | RDS **Multi-AZ** + **RDS Proxy (TLS)**           |
| **Tareas ECS**    | `1` (escalable manual)                          | `2` (`Auto Scaling`)         | `2+` Multi-AZ (`Auto Scaling` + WAF + Alarmas)   |
| **Foco**          | Aprender ECS, OIDC y `awslogs` con costo mínimo | Tráfico real moderado        | Alta disponibilidad, aislamiento total y pooling |

---

## 6. Checklist de Verificación CDK (Cuando Implementes esta Fase)

- [ ] Aserción CDK: existen subredes `Isolated`, `Private` y `Public` en 2 AZs.
- [ ] Aserción CDK: existe `AWS::EC2::VPCEndpoint` para S3 y `AWS::EC2::NatGateway` según `natGateways`.
- [ ] Aserción CDK: si `useRdsProxy: true`, existe `AWS::RDS::DBProxy` con `RequireTLS: true` y `DB_HOST` apunta al Proxy.
- [ ] Aserción CDK: `SG(rdsInstance)` solo acepta `:5432` desde `SG(rdsProxy)` (o `api`/`audit` cuando `useRdsProxy: false`).
- [ ] `npx cdk synth -c env=prod` y `npm run test -w infra` pasan al 100%.
