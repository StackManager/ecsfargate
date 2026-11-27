import { z } from 'zod';
import { type LogLevel } from '@osecs/observability';

const apiEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_ENV: z.string().trim().min(1).default('local'),
  APP_VERSION: z.string().trim().min(1).default('0.1.0'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
  AUDIT_SERVICE_URL: z.string().url().default('http://localhost:4000'),
  AUDIT_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(1500),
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

export interface ApiEnvConfig {
  port: number;
  appEnv: string;
  appVersion: string;
  logLevel: LogLevel;
  corsOrigin: string;
  auditServiceUrl: string;
  auditTimeoutMs: number;
  enableFaultInjection: boolean;
  dbHost: string;
  dbPort: number;
  dbName: string;
  dbUser: string;
  dbPassword: string;
  dbSsl: boolean;
}

export function loadApiEnv(rawEnv: NodeJS.ProcessEnv): ApiEnvConfig {
  const parsed = apiEnvSchema.parse(rawEnv);
  return {
    port: parsed.PORT,
    appEnv: parsed.APP_ENV,
    appVersion: parsed.APP_VERSION,
    logLevel: parsed.LOG_LEVEL,
    corsOrigin: parsed.CORS_ORIGIN,
    auditServiceUrl: parsed.AUDIT_SERVICE_URL,
    auditTimeoutMs: parsed.AUDIT_TIMEOUT_MS,
    enableFaultInjection: parsed.ENABLE_FAULT_INJECTION,
    dbHost: parsed.DB_HOST,
    dbPort: parsed.DB_PORT,
    dbName: parsed.DB_NAME,
    dbUser: parsed.DB_USER,
    dbPassword: parsed.DB_PASSWORD,
    dbSsl: parsed.DB_SSL,
  };
}
