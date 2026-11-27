import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Inject,
} from '@nestjs/common';
import { AppError, CORRELATION_ID_HEADER, type StructuredLogger } from '@osecs/observability';
import { type Response } from 'express';
import { AUDIT_LOGGER } from '../../domain/ports/tokens';
import { type RequestWithCorrelation } from './correlation-id.middleware';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  public constructor(@Inject(AUDIT_LOGGER) private readonly logger: StructuredLogger) {}

  public catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<RequestWithCorrelation>();
    const res = ctx.getResponse<Response>();

    const correlationId = req.correlationId ?? 'unknown';
    const durationMs = req.startTimeMs !== undefined ? Date.now() - req.startTimeMs : 0;
    const operation = `${req.method} ${req.originalUrl ?? req.url}`;

    let statusCode = 500;
    let errorCode = 'INTERNAL_ERROR';
    let message = 'Unexpected internal error';
    let details: Record<string, unknown> | undefined;

    if (exception instanceof AppError) {
      statusCode = exception.statusCode;
      errorCode = exception.errorCode;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      errorCode = statusCode === 404 ? 'NOT_FOUND' : 'HTTP_ERROR';
      message = exception.message;
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    this.logger.error(
      {
        correlationId,
        operation,
        statusCode,
        errorCode,
        durationMs,
        ...(details !== undefined ? { details } : {}),
      },
      message,
    );

    res.setHeader(CORRELATION_ID_HEADER, correlationId);
    res.status(statusCode).json({
      errorCode,
      message,
      statusCode,
      correlationId,
      service: 'audit-service',
      ...(details !== undefined ? { details } : {}),
    });
  }
}
