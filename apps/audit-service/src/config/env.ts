import { z } from 'zod';
import { type LogLevel } from '@osecs/observability';

const auditEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ENV: z.string().trim().min(1).default('local'),
  APP_VERSION: z.string().trim().min(1).default('0.1.0'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  ENABLE_FAULT_INJECTION: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  DB_HOST: z.string().trim().min(1).default('localhost'),
  DB_PORT: z.coerce.number().int().min(1).max(65535).default(5432),
  DB_NAME: z.string().trim().min(1).default('osecs'),
  DB_USER: z.string().trim().min(1).default('osecs'),
  DB_PASSWORD: z.string().min(1).default('osecs_local_pass'),
  DB_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export interface AuditEnvConfig {
  port: number;
  appEnv: string;
  appVersion: string;
  logLevel: LogLevel;
  enableFaultInjection: boolean;
  dbHost: string;
  dbPort: number;
  dbName: string;
  dbUser: string;
  dbPassword: string;
  dbSsl: boolean;
}

export function loadAuditEnv(rawEnv: NodeJS.ProcessEnv): AuditEnvConfig {
  const parsed = auditEnvSchema.parse(rawEnv);
  return {
    port: parsed.PORT,
    appEnv: parsed.APP_ENV,
    appVersion: parsed.APP_VERSION,
    logLevel: parsed.LOG_LEVEL,
    enableFaultInjection: parsed.ENABLE_FAULT_INJECTION,
    dbHost: parsed.DB_HOST,
    dbPort: parsed.DB_PORT,
    dbName: parsed.DB_NAME,
    dbUser: parsed.DB_USER,
    dbPassword: parsed.DB_PASSWORD,
    dbSsl: parsed.DB_SSL,
  };
}
