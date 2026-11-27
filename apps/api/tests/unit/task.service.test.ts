import { Writable } from 'node:stream';
import { type AppError, createStructuredLogger } from '@osecs/observability';
import { describe, expect, it } from 'vitest';
import { TaskService } from '../../src/application/task.service';
import { InMemoryTaskRepository } from '../../src/infrastructure/memory/in-memory-task.repository';
import { NoopAuditClient } from '../../src/infrastructure/memory/noop-audit.client';

function createSilentLogger() {
  return createStructuredLogger({
    service: 'tasks-api',
    env: 'test',
    destination: new Writable({ write: (_c, _e, cb) => cb() }),
  });
}

describe('TaskService', () => {
  it('creates, lists, toggles, and deletes tasks while recording audit events', async () => {
    const repo = new InMemoryTaskRepository();
    const auditClient = new NoopAuditClient();
    const service = new TaskService(repo, auditClient, createSilentLogger());

    const created = await service.createTask({ title: 'Deploy ECS' }, 'cid-1');
    expect(created.title).toBe('Deploy ECS');
    expect(created.completed).toBe(false);

    const list = await service.listTasks();
    expect(list).toHaveLength(1);

    const toggled = await service.toggleTask(created.id, 'cid-2');
    expect(toggled.completed).toBe(true);

    await service.deleteTask(created.id, 'cid-3');
    expect(await service.listTasks()).toHaveLength(0);

    expect(auditClient.recorded.map((item) => item.action)).toEqual([
      'TASK_CREATED',
      'TASK_TOGGLED',
      'TASK_DELETED',
    ]);
    expect(auditClient.recorded.map((item) => item.correlationId)).toEqual([
      'cid-1',
      'cid-2',
      'cid-3',
    ]);
  });

  it('throws TASK_NOT_FOUND (404) when toggling or deleting missing task', async () => {
    const service = new TaskService(
      new InMemoryTaskRepository(),
      new NoopAuditClient(),
      createSilentLogger(),
    );

    await expect(service.toggleTask('missing-id', 'cid-404')).rejects.toMatchObject<
      Partial<AppError>
    >({
      errorCode: 'TASK_NOT_FOUND',
      statusCode: 404,
    });
  });
});
