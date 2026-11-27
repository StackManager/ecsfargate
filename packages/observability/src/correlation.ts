import { randomUUID } from 'node:crypto';

export const CORRELATION_ID_HEADER = 'x-correlation-id' as const;
export const SIMULATE_ERROR_HEADER = 'x-simulate-error' as const;

/**
 * Extracts a safe correlation ID from incoming HTTP headers or generates a fresh UUID v4.
 */
export function resolveCorrelationId(headerValue?: string | string[]): string {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (trimmed.length > 0 && trimmed.length <= 128 && /^[a-zA-Z0-9._-]+$/.test(trimmed)) {
      return trimmed;
    }
  }
  return randomUUID();
}
