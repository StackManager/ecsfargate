import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Pool } from 'pg';
import {
  type AuditAction,
  type AuditEvent,
  type RecordAuditEventInput,
} from '../../domain/entities/audit-event.entity';
import { type AuditRepository } from '../../domain/ports/audit-repository.port';
import { DB_POOL } from '../../domain/ports/tokens';

interface AuditRow {
  id: string;
  task_id: string;
  action: AuditAction;
  actor_service: string;
  correlation_id: string;
  created_at: Date | string;
}

function mapRow(row: AuditRow): AuditEvent {
  return {
    id: row.id,
    taskId: row.task_id,
    action: row.action,
    actorService: row.actor_service,
    correlationId: row.correlation_id,
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

@Injectable()
export class PostgresAuditRepository implements AuditRepository {
  public constructor(@Inject(DB_POOL) private readonly pool: Pool) {}

  public async record(input: RecordAuditEventInput): Promise<AuditEvent> {
    const id = randomUUID();
    const result = await this.pool.query<AuditRow>(
      `INSERT INTO audit_events (id, task_id, action, actor_service, correlation_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, task_id, action, actor_service, correlation_id, created_at`,
      [id, input.taskId, input.action, input.actorService, input.correlationId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to insert audit event');
    }
    return mapRow(row);
  }

  public async listByTaskId(taskId: string): Promise<AuditEvent[]> {
    const result = await this.pool.query<AuditRow>(
      `SELECT id, task_id, action, actor_service, correlation_id, created_at
       FROM audit_events
       WHERE task_id = $1
       ORDER BY created_at DESC`,
      [taskId],
    );
    return result.rows.map(mapRow);
  }
}
