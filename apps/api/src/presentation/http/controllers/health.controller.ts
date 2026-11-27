import { Controller, Get, Inject } from '@nestjs/common';
import { AppError } from '@osecs/observability';
import { type ApiEnvConfig } from '../../../config/env';
import { type ReadinessProbe } from '../../../domain/ports/readiness-probe.port';
import { API_CONFIG, API_READINESS_PROBE } from '../../../domain/ports/tokens';

@Controller()
export class HealthController {
  public constructor(
    @Inject(API_READINESS_PROBE) private readonly readinessProbe: ReadinessProbe,
    @Inject(API_CONFIG) private readonly config: ApiEnvConfig,
  ) {}

  @Get('health')
  public getHealth(): { status: string; service: string; env: string } {
    return {
      status: 'ok',
      service: 'tasks-api',
      env: this.config.appEnv,
    };
  }

  @Get('ready')
  public async getReady(): Promise<{ status: string; service: string; dbLatencyMs: number }> {
    try {
      const dbLatencyMs = await this.readinessProbe.ping();
      return {
        status: 'ready',
        service: 'tasks-api',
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
