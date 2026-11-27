import { Controller, Headers, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  AppError,
  CORRELATION_ID_HEADER,
  type StructuredLogger,
  resolveCorrelationId,
} from '@osecs/observability';
import { type ApiEnvConfig } from '../../../config/env';
import { type AuditClient } from '../../../domain/ports/audit-client.port';
import { API_CONFIG, API_LOGGER, AUDIT_CLIENT } from '../../../domain/ports/tokens';

@Controller('api/chaos')
export class ChaosController {
  public constructor(
    @Inject(API_CONFIG) private readonly config: ApiEnvConfig,
    @Inject(AUDIT_CLIENT) private readonly auditClient: AuditClient,
    @Inject(API_LOGGER) private readonly logger: StructuredLogger,
  ) {}

  @Post(':scenario')
  @HttpCode(202)
  public async trigger(
    @Param('scenario') scenario: string,
    @Headers(CORRELATION_ID_HEADER) correlationHeader?: string,
  ): Promise<{ status: string; scenario: string; correlationId: string }> {
    if (!this.config.enableFaultInjection) {
      throw new AppError({
        errorCode: 'FAULT_INJECTION_DISABLED',
        statusCode: 404,
        message: 'Fault injection is disabled in this environment',
      });
    }

    const correlationId = resolveCorrelationId(correlationHeader);

    if (scenario === 'api-error') {
      throw new AppError({
        errorCode: 'API_SIMULATED_ERROR',
        statusCode: 500,
        message: 'Simulated internal error inside tasks-api',
        details: { scenario },
      });
    }

    if (scenario === 'audit-error' || scenario === 'audit-timeout') {
      await this.auditClient.recordTaskEvent({
        taskId: `chaos-${Date.now()}`,
        action: 'CHAOS_PROBE',
        correlationId,
        simulateError: scenario,
      });
      return { status: 'completed', scenario, correlationId };
    }

    if (scenario === 'db-failure') {
      throw new AppError({
        errorCode: 'DB_QUERY_FAILED',
        statusCode: 503,
        message: 'Simulated database connectivity failure in tasks-api',
        details: { scenario },
      });
    }

    if (scenario === 'process-crash') {
      this.logger.fatal(
        {
          correlationId,
          operation: 'POST /api/chaos/process-crash',
          errorCode: 'SIMULATED_PROCESS_CRASH',
        },
        'Simulating container crash via process.exit(1)',
      );
      setTimeout(() => process.exit(1), 150);
      return { status: 'crashing', scenario, correlationId };
    }

    throw new AppError({
      errorCode: 'UNKNOWN_CHAOS_SCENARIO',
      statusCode: 400,
      message: `Unknown chaos scenario: ${scenario}`,
    });
  }
}
