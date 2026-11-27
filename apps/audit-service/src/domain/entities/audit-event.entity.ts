export type AuditAction = 'TASK_CREATED' | 'TASK_TOGGLED' | 'TASK_DELETED' | 'CHAOS_PROBE';

export interface AuditEvent {
  id: string;
  taskId: string;
  action: AuditAction;
  actorService: string;
  correlationId: string;
  createdAt: string;
}

export interface RecordAuditEventInput {
  taskId: string;
  action: AuditAction;
  actorService: string;
  correlationId: string;
}
