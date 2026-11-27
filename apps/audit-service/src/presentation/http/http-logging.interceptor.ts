import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type StructuredLogger } from '@osecs/observability';
import { type Response } from 'express';
import { type Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AUDIT_LOGGER } from '../../domain/ports/tokens';
import { type RequestWithCorrelation } from './correlation-id.middleware';

@Injectable()
export class HttpLoggingInterceptor implements NestInterceptor {
  public constructor(@Inject(AUDIT_LOGGER) private readonly logger: StructuredLogger) {}

  public intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithCorrelation>();
    const res = http.getResponse<Response>();
    const start = req.startTimeMs ?? Date.now();

    return next.handle().pipe(
      tap(() => {
        const durationMs = Date.now() - start;
        this.logger.info(
          {
            correlationId: req.correlationId ?? 'unknown',
            operation: `${req.method} ${req.originalUrl ?? req.url}`,
            statusCode: res.statusCode,
            durationMs,
          },
          'HTTP request completed',
        );
      }),
    );
  }
}
