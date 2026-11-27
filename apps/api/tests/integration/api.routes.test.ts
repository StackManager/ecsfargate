import 'reflect-metadata';
import { Writable } from 'node:stream';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppError, createStructuredLogger } from '@osecs/observability';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { type ApiEnvConfig } from '../../src/config/env';
import { type AuditClient } from '../../src/domain/ports/audit-client.port';
import { InMemoryTaskRepository } from '../../src/infrastructure/memory/in-memory-task.repository';
import { NoopAuditClient } from '../../src/infrastructure/memory/noop-audit.client';

function createConfig(enableFaultInjection = true): ApiEnvConfig {
  return {
    port: 3000,
    appEnv: 'test',
    appVersion: '0.1.0',
    logLevel: 'error',
    corsOrigin: 'http://localhost:5173',
    auditServiceUrl: 'http://audit:4000',
    auditTimeoutMs: 1500,
    enableFaultInjection,
    dbHost: 'localhost',
    dbPort: 5432,
    dbName: 'osecs',
    dbUser: 'osecs',
    dbPassword: 'secret',
    dbSsl: false,
  };
}

describe('tasks-api HTTP routes', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    if (app !== undefined) {
      await app.close();
      app = undefined;
    }
  });

  async function buildTestApp(options?: {
    enableFaultInjection?: boolean;
    shouldFailReady?: boolean;
    auditClient?: AuditClient;
  }): Promise<INestApplication> {
    const logger = createStructuredLogger({
      service: 'tasks-api',
      env: 'test',
      destination: new Writable({ write: (_c, _e, cb) => cb() }),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.register({
          config: createConfig(options?.enableFaultInjection ?? true),
          logger,
          repository: new InMemoryTaskRepository(),
          auditClient: options?.auditClient ?? new NoopAuditClient(),
          readinessProbe: {
            async ping() {
              if (options?.shouldFailReady) {
                throw new Error('DB down');
              }
              return 3;
            },
          },
        }),
      ],
    }).compile();

    const nestApp = moduleRef.createNestApplication({ logger: false });
    await nestApp.init();
    app = nestApp;
    return nestApp;
  }

  it('serves /health, /ready, and /api/info', async () => {
    const nestApp = await buildTestApp();
    const server = nestApp.getHttpServer();

    const health = await request(server).get('/health').expect(200);
    expect(health.body.status).toBe('ok');

    const ready = await request(server).get('/ready').expect(200);
    expect(ready.body.status).toBe('ready');
    expect(ready.body.dbLatencyMs).toBe(3);

    const info = await request(server).get('/api/info').expect(200);
    expect(info.body.service).toBe('tasks-api');
    expect(info.body.faultInjectionEnabled).toBe(true);
  });

  it('performs tasks CRUD and validates payloads with Zod', async () => {
    const nestApp = await buildTestApp();
    const server = nestApp.getHttpServer();

    await request(server).post('/api/tasks').send({ title: '   ' }).expect(400);

    const created = await request(server)
      .post('/api/tasks')
      .set('x-correlation-id', 'cid-crud-1')
      .send({ title: 'Practice CloudWatch' })
      .expect(201);

    expect(created.headers['x-correlation-id']).toBe('cid-crud-1');
    const taskId = created.body.id as string;

    const toggled = await request(server).patch(`/api/tasks/${taskId}/toggle`).expect(200);
    expect(toggled.body.completed).toBe(true);

    const listed = await request(server).get('/api/tasks').expect(200);
    expect(listed.body.items).toHaveLength(1);

    await request(server).delete(`/api/tasks/${taskId}`).expect(204);
  });

  it('propagates upstream 502 and 504 errors from chaos scenarios with correlationId', async () => {
    const failingAuditClient: AuditClient = {
      async recordTaskEvent(input) {
        if (input.simulateError === 'audit-timeout') {
          throw new AppError({
            errorCode: 'UPSTREAM_AUDIT_TIMEOUT',
            statusCode: 504,
            message: 'audit-service timed out',
          });
        }
        throw new AppError({
          errorCode: 'UPSTREAM_AUDIT_FAILED',
          statusCode: 502,
          message: 'audit-service failed',
        });
      },
    };

    const nestApp = await buildTestApp({ auditClient: failingAuditClient });
    const server = nestApp.getHttpServer();

    const err502 = await request(server)
      .post('/api/chaos/audit-error')
      .set('x-correlation-id', 'cid-502')
      .expect(502);
    expect(err502.body.errorCode).toBe('UPSTREAM_AUDIT_FAILED');
    expect(err502.body.correlationId).toBe('cid-502');

    const err504 = await request(server)
      .post('/api/chaos/audit-timeout')
      .set('x-correlation-id', 'cid-504')
      .expect(504);
    expect(err504.body.errorCode).toBe('UPSTREAM_AUDIT_TIMEOUT');
    expect(err504.body.correlationId).toBe('cid-504');

    const err500 = await request(server)
      .post('/api/chaos/api-error')
      .set('x-correlation-id', 'cid-500')
      .expect(500);
    expect(err500.body.errorCode).toBe('API_SIMULATED_ERROR');
  });

  it('blocks chaos scenarios with 404 when ENABLE_FAULT_INJECTION is false', async () => {
    const nestApp = await buildTestApp({ enableFaultInjection: false });
    const res = await request(nestApp.getHttpServer()).post('/api/chaos/api-error').expect(404);
    expect(res.body.errorCode).toBe('FAULT_INJECTION_DISABLED');
  });
});
