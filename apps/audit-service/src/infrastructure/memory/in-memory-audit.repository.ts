import { randomUUID } from 'node:crypto';
import {
  type AuditEvent,
  type RecordAuditEventInput,
} from '../../domain/entities/audit-event.entity';
import { type AuditRepository } from '../../domain/ports/audit-repository.port';

export class InMemoryAuditRepository implements AuditRepository {
  private readonly events: AuditEvent[] = [];

  public async record(input: RecordAuditEventInput): Promise<AuditEvent> {
    const event: AuditEvent = {
      id: randomUUID(),
      taskId: input.taskId,
      action: input.action,
      actorService: input.actorService,
      correlationId: input.correlationId,
      createdAt: new Date().toISOString(),
    };
    this.events.unshift(event);
    return event;
  }

  public async listByTaskId(taskId: string): Promise<AuditEvent[]> {
    return this.events.filter((event) => event.taskId === taskId);
  }
}
