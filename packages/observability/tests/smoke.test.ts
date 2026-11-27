import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import {
  AppError,
  CORRELATION_ID_HEADER,
  createStructuredLogger,
  resolveCorrelationId,
} from '../src/index';

describe('observability', () => {
  it('resolves valid incoming correlation ids and generates UUID fallback', () => {
    expect(CORRELATION_ID_HEADER).toBe('x-correlation-id');
    expect(resolveCorrelationId('cid-abc-123')).toBe('cid-abc-123');
    expect(resolveCorrelationId('   ')).toMatch(/^[0-9a-f-]{36}$/i);
    expect(resolveCorrelationId(undefined)).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('writes single-line JSON logs with level label, service, correlationId and errorCode', () => {
    const chunks: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });

    const logger = createStructuredLogger({
      service: 'audit-service',
      env: 'test',
      hostname: 'task-1',
      destination: stream,
    });

    logger.error(
      {
        correlationId: 'cid-999',
        operation: 'POST /internal/audit',
        statusCode: 500,
        errorCode: 'AUDIT_STORAGE_ERROR',
        durationMs: 12,
        password: 'secret',
      },
      'Simulated error',
    );

    expect(chunks).toHaveLength(1);
    const parsed = JSON.parse(chunks[0] ?? '') as Record<string, unknown>;
    expect(parsed.level).toBe('error');
    expect(parsed.service).toBe('audit-service');
    expect(parsed.env).toBe('test');
    expect(parsed.hostname).toBe('task-1');
    expect(parsed.correlationId).toBe('cid-999');
    expect(parsed.errorCode).toBe('AUDIT_STORAGE_ERROR');
    expect(parsed.password).toBe('[REDACTED]');
    expect(parsed.msg).toBe('Simulated error');
  });

  it('constructs operational AppError instances', () => {
    const err = new AppError({
      errorCode: 'UPSTREAM_AUDIT_TIMEOUT',
      statusCode: 504,
      message: 'Audit service timed out',
    });
    expect(err.errorCode).toBe('UPSTREAM_AUDIT_TIMEOUT');
    expect(err.statusCode).toBe(504);
    expect(err.isOperational).toBe(true);
  });
});
