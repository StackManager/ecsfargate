import { type AuditEvent, type RecordAuditEventInput } from '../entities/audit-event.entity';

export interface AuditRepository {
  record(input: RecordAuditEventInput): Promise<AuditEvent>;
  listByTaskId(taskId: string): Promise<AuditEvent[]>;
}
