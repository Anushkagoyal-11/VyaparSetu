import { randomUUID } from 'node:crypto';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import { runWithCorrelationContext } from '@vyaparsetu/logger';
import { type NextFunction, type Request, type Response } from 'express';

export const CORRELATION_ID_HEADER = 'x-correlation-id';

export interface CorrelatedRequest extends Request {
  correlationId?: string;
}

@Injectable()
export class CorrelationMiddleware implements NestMiddleware {
  use(req: CorrelatedRequest, res: Response, next: NextFunction): void {
    const incomingHeader = req.header(CORRELATION_ID_HEADER) ?? req.header('x-request-id');
    const correlationId =
      incomingHeader && incomingHeader.trim().length > 0 && incomingHeader.length <= 128
        ? incomingHeader.trim()
        : randomUUID();

    req.correlationId = correlationId;
    res.setHeader(CORRELATION_ID_HEADER, correlationId);

    runWithCorrelationContext({ correlationId }, () => {
      next();
    });
  }
}
