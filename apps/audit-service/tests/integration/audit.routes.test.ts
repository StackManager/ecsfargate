import 'reflect-metadata';
import { Writable } from 'node:stream';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createStructuredLogger } from '@osecs/observability';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { type AuditEnvConfig } from '../../src/config/env';
import { InMemoryAuditRepository } from '../../src/infrastructure/memory/in-memory-audit.repository';

function createConfig(enableFaultInjection = true): AuditEnvConfig {
  return {
    port: 4000,
    appEnv: 'test',
    appVersion: '0.1.0',
    logLevel: 'error',
    enableFaultInjection,
    dbHost: 'localhost',
    dbPort: 5432,
    dbName: 'osecs',
    dbUser: 'osecs',
    dbPassword: 'secret',
    dbSsl: false,
  };
}

describe('audit-service HTTP routes', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    if (app !== undefined) {
      await app.close();
      app = undefined;
    }
  });

  async function buildTestApp(shouldFailReady = false): Promise<INestApplication> {
    const logger = createStructuredLogger({
      service: 'audit-service',
      env: 'test',
      destination: new Writable({ write: (_c, _e, cb) => cb() }),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.register({
          config: createConfig(true),
          logger,
          repository: new InMemoryAuditRepository(),
          readinessProbe: {
            async ping() {
              if (shouldFailReady) {
                throw new Error('DB offline');
              }
              return 2;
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

  it('returns health and readiness statuses', async () => {
    const nestApp = await buildTestApp(false);
    const server = nestApp.getHttpServer();

    const healthRes = await request(server).get('/health').expect(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.service).toBe('audit-service');

    const readyRes = await request(server).get('/ready').expect(200);
    expect(readyRes.body.status).toBe('ready');
    expect(readyRes.body.dbLatencyMs).toBe(2);
  });

  it('returns 503 on /ready when database fails', async () => {
    const nestApp = await buildTestApp(true);
    const res = await request(nestApp.getHttpServer())
      .get('/ready')
      .set('x-correlation-id', 'cid-ready-fail')
      .expect(503);

    expect(res.body.errorCode).toBe('DB_NOT_READY');
    expect(res.body.correlationId).toBe('cid-ready-fail');
    expect(res.headers['x-correlation-id']).toBe('cid-ready-fail');
  });

  it('records and retrieves audit events propagating x-correlation-id', async () => {
    const nestApp = await buildTestApp(false);
    const server = nestApp.getHttpServer();

    const createRes = await request(server)
      .post('/internal/audit')
      .set('x-correlation-id', 'cid-flow-1')
      .send({ taskId: 'task-42', action: 'TASK_CREATED', actorService: 'tasks-api' })
      .expect(201);

    expect(createRes.headers['x-correlation-id']).toBe('cid-flow-1');
    expect(createRes.body.correlationId).toBe('cid-flow-1');

    const listRes = await request(server).get('/internal/audit/task-42').expect(200);
    expect(listRes.body.items).toHaveLength(1);
  });

  it('returns 500 AUDIT_STORAGE_ERROR when x-simulate-error=audit-error is sent', async () => {
    const nestApp = await buildTestApp(false);
    const res = await request(nestApp.getHttpServer())
      .post('/internal/audit')
      .set('x-correlation-id', 'cid-sim-500')
      .set('x-simulate-error', 'audit-error')
      .send({ taskId: 'task-chaos', action: 'CHAOS_PROBE', actorService: 'tasks-api' })
      .expect(500);

    expect(res.body.errorCode).toBe('AUDIT_STORAGE_ERROR');
    expect(res.body.correlationId).toBe('cid-sim-500');
  });
});
