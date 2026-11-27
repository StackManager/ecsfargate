import os from 'node:os';
import pino, { type DestinationStream, type Logger as PinoLogger } from 'pino';

export type ServiceName = 'tasks-api' | 'audit-service' | 'web';
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export interface LogContext {
  correlationId?: string;
  operation?: string;
  statusCode?: number;
  errorCode?: string;
  durationMs?: number;
  [key: string]: unknown;
}

export interface StructuredLogger {
  debug(context: LogContext, message: string): void;
  info(context: LogContext, message: string): void;
  warn(context: LogContext, message: string): void;
  error(context: LogContext, message: string): void;
  fatal(context: LogContext, message: string): void;
  child(bindings: LogContext): StructuredLogger;
}

export interface CreateLoggerOptions {
  service: ServiceName;
  env: string;
  level?: LogLevel;
  hostname?: string;
  destination?: DestinationStream;
}

function wrapPino(instance: PinoLogger): StructuredLogger {
  return {
    debug(context, message) {
      instance.debug(context, message);
    },
    info(context, message) {
      instance.info(context, message);
    },
    warn(context, message) {
      instance.warn(context, message);
    },
    error(context, message) {
      instance.error(context, message);
    },
    fatal(context, message) {
      instance.fatal(context, message);
    },
    child(bindings) {
      return wrapPino(instance.child(bindings));
    },
  };
}

/**
 * Creates a single-line JSON logger formatted for CloudWatch awslogs and Logs Insights.
 */
export function createStructuredLogger(options: CreateLoggerOptions): StructuredLogger {
  const pinoOptions: pino.LoggerOptions = {
    level: options.level ?? 'info',
    base: {
      service: options.service,
      env: options.env,
      hostname: options.hostname ?? os.hostname(),
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    redact: {
      paths: ['password', '*.password', 'authorization', 'headers.authorization'],
      censor: '[REDACTED]',
    },
  };

  const instance =
    options.destination !== undefined ? pino(pinoOptions, options.destination) : pino(pinoOptions);

  return wrapPino(instance);
}
