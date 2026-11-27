import { Writable } from 'node:stream';
import { type AppError, createStructuredLogger } from '@osecs/observability';
import { describe, expect, it } from 'vitest';
import { AuditService } from '../../src/application/audit.service';
import { type AuditEnvConfig } from '../../src/config/env';
import { InMemoryAuditRepository } from '../../src/infrastructure/memory/in-memory-audit.repository';

function createTestConfig(enableFaultInjection: boolean): AuditEnvConfig {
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

describe('AuditService', () => {
  it('records and lists audit events by taskId', async () => {
    const repo = new InMemoryAuditRepository();
    const logger = createStructuredLogger({
      service: 'audit-service',
      env: 'test',
      destination: new Writable({ write: (_c, _e, cb) => cb() }),
    });
    const service = new AuditService(repo, logger, createTestConfig(true));

    const created = await service.recordEvent({
      taskId: 'task-1',
      action: 'TASK_CREATED',
      actorService: 'tasks-api',
      correlationId: 'cid-1',
    });

    expect(created.taskId).toBe('task-1');
    expect(created.correlationId).toBe('cid-1');
    const items = await service.listByTaskId('task-1');
    expect(items).toHaveLength(1);
    expect(items[0]?.action).toBe('TASK_CREATED');
  });

  it('throws AUDIT_STORAGE_ERROR when fault injection is enabled and scenario is audit-error', async () => {
    const repo = new InMemoryAuditRepository();
    const logger = createStructuredLogger({
      service: 'audit-service',
      env: 'test',
      destination: new Writable({ write: (_c, _e, cb) => cb() }),
    });
    const service = new AuditService(repo, logger, createTestConfig(true));

    await expect(
      service.recordEvent(
        {
          taskId: 'task-1',
          action: 'CHAOS_PROBE',
          actorService: 'tasks-api',
          correlationId: 'cid-err',
        },
        'audit-error',
      ),
    ).rejects.toMatchObject<Partial<AppError>>({
      errorCode: 'AUDIT_STORAGE_ERROR',
      statusCode: 500,
    });
  });

  it('ignores simulated errors when ENABLE_FAULT_INJECTION is false', async () => {
    const repo = new InMemoryAuditRepository();
    const logger = createStructuredLogger({
      service: 'audit-service',
      env: 'test',
      destination: new Writable({ write: (_c, _e, cb) => cb() }),
    });
    const service = new AuditService(repo, logger, createTestConfig(false));

    const event = await service.recordEvent(
      {
        taskId: 'task-2',
        action: 'TASK_CREATED',
        actorService: 'tasks-api',
        correlationId: 'cid-safe',
      },
      'audit-error',
    );
    expect(event.taskId).toBe('task-2');
  });
});
