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
import { TaskService } from './application/task.service';
import { type ApiEnvConfig, loadApiEnv } from './config/env';
import { type AuditClient } from './domain/ports/audit-client.port';
import { type ReadinessProbe } from './domain/ports/readiness-probe.port';
import { type TaskRepository } from './domain/ports/task-repository.port';
import {
  API_CONFIG,
  API_DB_POOL,
  API_LOGGER,
  API_READINESS_PROBE,
  AUDIT_CLIENT,
  TASK_REPOSITORY,
} from './domain/ports/tokens';
import { DatabaseLifecycle } from './infrastructure/db/database.lifecycle';
import { createDbPool } from './infrastructure/db/pool';
import { PostgresReadinessProbe } from './infrastructure/db/postgres-readiness.probe';
import { PostgresTaskRepository } from './infrastructure/db/postgres-task.repository';
import { HttpAuditClient } from './infrastructure/http/http-audit.client';
import { ChaosController } from './presentation/http/controllers/chaos.controller';
import { HealthController } from './presentation/http/controllers/health.controller';
import { InfoController } from './presentation/http/controllers/info.controller';
import { TasksController } from './presentation/http/controllers/tasks.controller';
import { CorrelationIdMiddleware } from './presentation/http/correlation-id.middleware';
import { GlobalExceptionFilter } from './presentation/http/global-exception.filter';
import { HttpLoggingInterceptor } from './presentation/http/http-logging.interceptor';

export interface ApiModuleOptions {
  config?: ApiEnvConfig;
  logger?: StructuredLogger;
  repository?: TaskRepository;
  auditClient?: AuditClient;
  readinessProbe?: ReadinessProbe;
  pool?: Pool;
}

@Module({})
export class AppModule implements NestModule {
  public configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
  }

  public static register(options: ApiModuleOptions = {}): DynamicModule {
    const config = options.config ?? loadApiEnv(process.env);
    const logger =
      options.logger ??
      createStructuredLogger({
        service: 'tasks-api',
        env: config.appEnv,
        level: config.logLevel,
      });

    const providers: Provider[] = [
      { provide: API_CONFIG, useValue: config },
      { provide: API_LOGGER, useValue: logger },
      TaskService,
      { provide: APP_INTERCEPTOR, useClass: HttpLoggingInterceptor },
      { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    ];

    const usesCustomPersistence =
      options.repository !== undefined && options.readinessProbe !== undefined;

    if (!usesCustomPersistence) {
      const pool = options.pool ?? createDbPool(config);
      providers.push({ provide: API_DB_POOL, useValue: pool }, DatabaseLifecycle);
    }

    providers.push(
      options.repository !== undefined
        ? { provide: TASK_REPOSITORY, useValue: options.repository }
        : { provide: TASK_REPOSITORY, useClass: PostgresTaskRepository },
      options.auditClient !== undefined
        ? { provide: AUDIT_CLIENT, useValue: options.auditClient }
        : { provide: AUDIT_CLIENT, useClass: HttpAuditClient },
      options.readinessProbe !== undefined
        ? { provide: API_READINESS_PROBE, useValue: options.readinessProbe }
        : { provide: API_READINESS_PROBE, useClass: PostgresReadinessProbe },
    );

    return {
      module: AppModule,
      controllers: [HealthController, InfoController, TasksController, ChaosController],
      providers,
    };
  }
}
