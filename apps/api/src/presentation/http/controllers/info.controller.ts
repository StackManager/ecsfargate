import os from 'node:os';
import { Controller, Get, Inject } from '@nestjs/common';
import { type ApiEnvConfig } from '../../../config/env';
import { API_CONFIG } from '../../../domain/ports/tokens';

@Controller('api/info')
export class InfoController {
  public constructor(@Inject(API_CONFIG) private readonly config: ApiEnvConfig) {}

  @Get()
  public getInfo(): {
    service: string;
    env: string;
    version: string;
    hostname: string;
    uptimeSeconds: number;
    faultInjectionEnabled: boolean;
  } {
    return {
      service: 'tasks-api',
      env: this.config.appEnv,
      version: this.config.appVersion,
      hostname: os.hostname(),
      uptimeSeconds: Math.floor(process.uptime()),
      faultInjectionEnabled: this.config.enableFaultInjection,
    };
  }
}
