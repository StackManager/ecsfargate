import { Inject, Injectable } from '@nestjs/common';
import { AppError, type StructuredLogger } from '@osecs/observability';
import { type AuditEnvConfig } from '../config/env';
import { type AuditEvent, type RecordAuditEventInput } from '../domain/entities/audit-event.entity';
import { type AuditRepository } from '../domain/ports/audit-repository.port';
import { AUDIT_CONFIG, AUDIT_LOGGER, AUDIT_REPOSITORY } from '../domain/ports/tokens';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class AuditService {
  public constructor(
    @Inject(AUDIT_REPOSITORY) private readonly repository: AuditRepository,
    @Inject(AUDIT_LOGGER) private readonly logger: StructuredLogger,
    @Inject(AUDIT_CONFIG) private readonly config: AuditEnvConfig,
  ) {}

  public async recordEvent(
    input: RecordAuditEventInput,
    simulateError?: string,
  ): Promise<AuditEvent> {
    if (this.config.enableFaultInjection && simulateError !== undefined) {
      await this.applyFaultSimulation(simulateError, input.correlationId);
    }

    const event = await this.repository.record(input);
    this.logger.info(
      {
        correlationId: input.correlationId,
        operation: 'audit.recordEvent',
        taskId: input.taskId,
        action: input.action,
      },
      'Audit event persisted',
    );
    return event;
  }

  public async listByTaskId(taskId: string): Promise<AuditEvent[]> {
    return this.repository.listByTaskId(taskId);
  }

  private async applyFaultSimulation(scenario: string, correlationId: string): Promise<void> {
    if (scenario === 'audit-error') {
      throw new AppError({
        errorCode: 'AUDIT_STORAGE_ERROR',
        statusCode: 500,
        message: 'Simulated failure persisting audit event in audit-service',
        details: { scenario },
      });
    }

    if (scenario === 'audit-timeout') {
      this.logger.warn(
        {
          correlationId,
          operation: 'audit.faultSimulation',
          scenario,
        },
        'Simulating downstream latency in audit-service (3000ms)',
      );
      await sleep(3000);
      return;
    }

    if (scenario === 'db-failure') {
      throw new AppError({
        errorCode: 'DB_QUERY_FAILED',
        statusCode: 503,
        message: 'Simulated PostgreSQL connectivity failure in audit-service',
        details: { scenario },
      });
    }
  }
}
