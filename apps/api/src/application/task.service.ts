import { Inject, Injectable } from '@nestjs/common';
import { AppError, type StructuredLogger } from '@osecs/observability';
import { type CreateTaskInput, type Task } from '../domain/entities/task.entity';
import { type AuditClient } from '../domain/ports/audit-client.port';
import { type TaskRepository } from '../domain/ports/task-repository.port';
import { API_LOGGER, AUDIT_CLIENT, TASK_REPOSITORY } from '../domain/ports/tokens';

@Injectable()
export class TaskService {
  public constructor(
    @Inject(TASK_REPOSITORY) private readonly repository: TaskRepository,
    @Inject(AUDIT_CLIENT) private readonly auditClient: AuditClient,
    @Inject(API_LOGGER) private readonly logger: StructuredLogger,
  ) {}

  public async listTasks(): Promise<Task[]> {
    return this.repository.list();
  }

  public async createTask(
    input: CreateTaskInput,
    correlationId: string,
    simulateError?: string,
  ): Promise<Task> {
    const task = await this.repository.create(input);
    await this.auditClient.recordTaskEvent({
      taskId: task.id,
      action: 'TASK_CREATED',
      correlationId,
      ...(simulateError !== undefined ? { simulateError } : {}),
    });

    this.logger.info(
      { correlationId, operation: 'tasks.create', taskId: task.id },
      'Task created and audited',
    );
    return task;
  }

  public async toggleTask(id: string, correlationId: string): Promise<Task> {
    const updated = await this.repository.toggleDone(id);
    if (updated === null) {
      throw new AppError({
        errorCode: 'TASK_NOT_FOUND',
        statusCode: 404,
        message: `Task ${id} not found`,
      });
    }

    await this.auditClient.recordTaskEvent({
      taskId: updated.id,
      action: 'TASK_TOGGLED',
      correlationId,
    });

    this.logger.info(
      {
        correlationId,
        operation: 'tasks.toggle',
        taskId: updated.id,
        completed: updated.completed,
      },
      'Task toggled and audited',
    );
    return updated;
  }

  public async deleteTask(id: string, correlationId: string): Promise<void> {
    const deleted = await this.repository.delete(id);
    if (!deleted) {
      throw new AppError({
        errorCode: 'TASK_NOT_FOUND',
        statusCode: 404,
        message: `Task ${id} not found`,
      });
    }

    await this.auditClient.recordTaskEvent({
      taskId: id,
      action: 'TASK_DELETED',
      correlationId,
    });

    this.logger.info(
      { correlationId, operation: 'tasks.delete', taskId: id },
      'Task deleted and audited',
    );
  }
}
