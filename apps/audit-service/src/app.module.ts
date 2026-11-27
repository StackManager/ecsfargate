import {
  type DynamicModule,
  type MiddlewareConsumer,
  Module,
  type NestModule,
  type Provider,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { createStructuredLogger, type StructuredLogger } from '@osecs/observability';
import { type Pool } from 'pg';
import { AuditService } from './application/audit.service';
import { type AuditEnvConfig, loadAuditEnv } from './config/env';
import { type AuditRepository } from './domain/ports/audit-repository.port';
import { type ReadinessProbe } from './domain/ports/readiness-probe.port';
import {
  AUDIT_CONFIG,
  AUDIT_LOGGER,
  AUDIT_READINESS_PROBE,
  AUDIT_REPOSITORY,
  DB_POOL,
} from './domain/ports/tokens';
import { DatabaseLifecycle } from './infrastructure/db/database.lifecycle';
import { createDbPool } from './infrastructure/db/pool';
import { PostgresAuditRepository } from './infrastructure/db/postgres-audit.repository';
import { PostgresReadinessProbe } from './infrastructure/db/postgres-readiness.probe';
import { AuditController } from './presentation/http/controllers/audit.controller';
import { HealthController } from './presentation/http/controllers/health.controller';
import { CorrelationIdMiddleware } from './presentation/http/correlation-id.middleware';
import { GlobalExceptionFilter } from './presentation/http/global-exception.filter';
import { HttpLoggingInterceptor } from './presentation/http/http-logging.interceptor';

export interface AuditModuleOptions {
  config?: AuditEnvConfig;
  logger?: StructuredLogger;
  repository?: AuditRepository;
  readinessProbe?: ReadinessProbe;
  pool?: Pool;
}

@Module({})
export class AppModule implements NestModule {
  public configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }

  public static register(options: AuditModuleOptions = {}): DynamicModule {
    const config = options.config ?? loadAuditEnv(process.env);
    const logger =
      options.logger ??
      createStructuredLogger({
        service: 'audit-service',
        env: config.appEnv,
        level: config.logLevel,
      });

    const providers: Provider[] = [
      { provide: AUDIT_CONFIG, useValue: config },
      { provide: AUDIT_LOGGER, useValue: logger },
      AuditService,
      { provide: APP_INTERCEPTOR, useClass: HttpLoggingInterceptor },
      { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    ];

    const usesCustomPersistence =
      options.repository !== undefined && options.readinessProbe !== undefined;

    if (!usesCustomPersistence) {
      const pool = options.pool ?? createDbPool(config);
      providers.push({ provide: DB_POOL, useValue: pool }, DatabaseLifecycle);
    }

    providers.push(
      options.repository !== undefined
        ? { provide: AUDIT_REPOSITORY, useValue: options.repository }
        : { provide: AUDIT_REPOSITORY, useClass: PostgresAuditRepository },
      options.readinessProbe !== undefined
        ? { provide: AUDIT_READINESS_PROBE, useValue: options.readinessProbe }
        : { provide: AUDIT_READINESS_PROBE, useClass: PostgresReadinessProbe },
    );

    return {
      module: AppModule,
      controllers: [HealthController, AuditController],
      providers,
    };
  }
}
