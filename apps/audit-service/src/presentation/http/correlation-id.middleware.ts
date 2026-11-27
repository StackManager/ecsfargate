import { Injectable, type NestMiddleware } from '@nestjs/common';
import { CORRELATION_ID_HEADER, resolveCorrelationId } from '@osecs/observability';
import { type NextFunction, type Request, type Response } from 'express';

export interface RequestWithCorrelation extends Request {
  correlationId?: string;
  startTimeMs?: number;
}

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  public use(req: RequestWithCorrelation, res: Response, next: NextFunction): void {
    const correlationId = resolveCorrelationId(req.headers[CORRELATION_ID_HEADER]);
    req.correlationId = correlationId;
    req.startTimeMs = Date.now();
    res.setHeader(CORRELATION_ID_HEADER, correlationId);
    next();
  }
}
