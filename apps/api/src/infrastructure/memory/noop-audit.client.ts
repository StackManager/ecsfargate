import { type AuditClient, type AuditEventRequest } from '../../domain/ports/audit-client.port';

export class NoopAuditClient implements AuditClient {
  public readonly recorded: AuditEventRequest[] = [];

  public async recordTaskEvent(input: AuditEventRequest): Promise<void> {
    this.recorded.push(input);
  }
}
