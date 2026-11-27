import { Inject, Injectable } from '@nestjs/common';
import {
  AppError,
  CORRELATION_ID_HEADER,
  SIMULATE_ERROR_HEADER,
  type StructuredLogger,
} from '@osecs/observability';
import { type ApiEnvConfig } from '../../config/env';
import { type AuditClient, type AuditEventRequest } from '../../domain/ports/audit-client.port';
import { API_CONFIG, API_LOGGER } from '../../domain/ports/tokens';

@Injectable()
export class HttpAuditClient implements AuditClient {
  public constructor(
    @Inject(API_CONFIG) private readonly config: ApiEnvConfig,
    @Inject(API_LOGGER) private readonly logger: StructuredLogger,
  ) {}

  public async recordTaskEvent(input: AuditEventRequest): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.auditTimeoutMs);
    const start = Date.now();

    try {
      const headers: Record<string, string> = {
        'content-type': 'application/json',
        [CORRELATION_ID_HEADER]: input.correlationId,
      };
      if (input.simulateError !== undefined) {
        headers[SIMULATE_ERROR_HEADER] = input.simulateError;
      }

      const response = await fetch(`${this.config.auditServiceUrl}/internal/audit`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          taskId: input.taskId,
          action: input.action,
          actorService: 'tasks-api',
        }),
        signal: controller.signal,
      });

      const durationMs = Date.now() - start;

      if (!response.ok) {
        const bodyText = await response.text();
        this.logger.error(
          {
            correlationId: input.correlationId,
            operation: 'auditClient.recordTaskEvent',
            statusCode: response.status,
            errorCode: 'UPSTREAM_AUDIT_FAILED',
            durationMs,
            upstreamBody: bodyText,
          },
          'audit-service returned non-2xx status',
        );
        throw new AppError({
          errorCode: 'UPSTREAM_AUDIT_FAILED',
          statusCode: 502,
          message: `audit-service failed with HTTP ${response.status}`,
          details: { upstreamStatus: response.status },
        });
      }

      this.logger.info(
        {
          correlationId: input.correlationId,
          operation: 'auditClient.recordTaskEvent',
          statusCode: response.status,
          durationMs,
        },
        'audit-service recorded event',
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      const durationMs = Date.now() - start;
      const isTimeout = error instanceof Error && error.name === 'AbortError';

      if (isTimeout) {
        this.logger.error(
          {
            correlationId: input.correlationId,
            operation: 'auditClient.recordTaskEvent',
            statusCode: 504,
            errorCode: 'UPSTREAM_AUDIT_TIMEOUT',
            durationMs,
          },
          'audit-service request timed out',
        );
        throw new AppError({
          errorCode: 'UPSTREAM_AUDIT_TIMEOUT',
          statusCode: 504,
          message: `audit-service exceeded timeout (${this.config.auditTimeoutMs}ms)`,
          cause: error,
        });
      }

      this.logger.error(
        {
          correlationId: input.correlationId,
          operation: 'auditClient.recordTaskEvent',
          statusCode: 502,
          errorCode: 'UPSTREAM_AUDIT_FAILED',
          durationMs,
          errMessage: error instanceof Error ? error.message : 'Unknown fetch error',
        },
        'Failed to reach audit-service',
      );
      throw new AppError({
        errorCode: 'UPSTREAM_AUDIT_FAILED',
        statusCode: 502,
        message: 'Unable to reach audit-service',
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
