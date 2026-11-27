export type AuditEventAction = 'TASK_CREATED' | 'TASK_TOGGLED' | 'TASK_DELETED' | 'CHAOS_PROBE';

export interface AuditEventRequest {
  taskId: string;
  action: AuditEventAction;
  correlationId: string;
  simulateError?: string;
}

export interface AuditClient {
  recordTaskEvent(input: AuditEventRequest): Promise<void>;
}
