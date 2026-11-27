import { Controller, Get, Inject } from '@nestjs/common';
import { AppError } from '@osecs/observability';
import { type AuditEnvConfig } from '../../../config/env';
import { type ReadinessProbe } from '../../../domain/ports/readiness-probe.port';
import { AUDIT_CONFIG, AUDIT_READINESS_PROBE } from '../../../domain/ports/tokens';

@Controller()
export class HealthController {
  public constructor(
    @Inject(AUDIT_READINESS_PROBE) private readonly readinessProbe: ReadinessProbe,
    @Inject(AUDIT_CONFIG) private readonly config: AuditEnvConfig,
  ) {}

  @Get('health')
  public getHealth(): { status: string; service: string; env: string } {
    return {
      status: 'ok',
      service: 'audit-service',
      env: this.config.appEnv,
    };
  }

  @Get('ready')
  public async getReady(): Promise<{ status: string; service: string; dbLatencyMs: number }> {
    try {
      const dbLatencyMs = await this.readinessProbe.ping();
      return {
        status: 'ready',
        service: 'audit-service',
        dbLatencyMs,
      };
    } catch (error) {
      throw new AppError({
        errorCode: 'DB_NOT_READY',
        statusCode: 503,
        message: 'PostgreSQL readiness check failed',
        cause: error,
      });
    }
  }
}
