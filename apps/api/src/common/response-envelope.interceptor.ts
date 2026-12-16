import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type ApiSuccessResponse } from '@vyaparsetu/shared-types';
import { type Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { type CorrelatedRequest } from './correlation.middleware';

@Injectable()
export class ResponseEnvelopeInterceptor<T> implements NestInterceptor<T, ApiSuccessResponse<T>> {
  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<ApiSuccessResponse<T>> {
    const req = context.switchToHttp().getRequest<CorrelatedRequest>();
    const requestId = req.correlationId ?? 'unknown';

    return next.handle().pipe(
      map((data) => ({
        success: true as const,
        data,
        meta: {
          requestId,
          timestamp: new Date().toISOString(),
        },
      })),
    );
  }
}
