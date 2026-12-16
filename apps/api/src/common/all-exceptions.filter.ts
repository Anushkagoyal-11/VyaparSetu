import {
  type ArgumentsHost,
  type ExceptionFilter,
  Catch,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { type AppLogger } from '@vyaparsetu/logger';
import { type ApiErrorDetail, type ApiErrorResponse, ErrorCode } from '@vyaparsetu/shared-types';
import { type Response } from 'express';
import { type CorrelatedRequest } from './correlation.middleware';

interface StructuredExceptionPayload {
  code?: string;
  message?: string | string[];
  details?: ApiErrorDetail[];
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<CorrelatedRequest>();
    const requestId = req.correlationId ?? 'unknown';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: string = ErrorCode.INTERNAL_ERROR;
    let message = 'An unexpected internal error occurred';
    let details: ApiErrorDetail[] | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const rawResponse = exception.getResponse();
      code = this.mapStatusToErrorCode(statusCode);

      if (typeof rawResponse === 'string') {
        message = rawResponse;
      } else if (typeof rawResponse === 'object' && rawResponse !== null) {
        const payload = rawResponse as StructuredExceptionPayload;
        if (typeof payload.code === 'string') {
          code = payload.code;
        }
        if (Array.isArray(payload.message)) {
          message = 'Request validation failed';
          details = payload.message.map((item) => ({ message: item }));
        } else if (typeof payload.message === 'string') {
          message = payload.message;
        }
        if (Array.isArray(payload.details)) {
          details = payload.details;
        }
      }
    } else {
      this.logger.error(
        {
          err:
            exception instanceof Error
              ? { name: exception.name, message: exception.message, stack: exception.stack }
              : exception,
          path: req.url,
          method: req.method,
          requestId,
        },
        'Unhandled exception in HTTP pipeline',
      );
    }

    const body: ApiErrorResponse = {
      success: false,
      error: {
        code,
        message,
        ...(details && details.length > 0 ? { details } : {}),
      },
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
      },
    };

    res.status(statusCode).json(body);
  }

  private mapStatusToErrorCode(status: number): ErrorCode {
    const statusMap: Record<number, ErrorCode> = {
      [HttpStatus.BAD_REQUEST]: ErrorCode.VALIDATION_ERROR,
      [HttpStatus.UNAUTHORIZED]: ErrorCode.UNAUTHORIZED,
      [HttpStatus.FORBIDDEN]: ErrorCode.FORBIDDEN,
      [HttpStatus.NOT_FOUND]: ErrorCode.NOT_FOUND,
      [HttpStatus.CONFLICT]: ErrorCode.CONFLICT,
      [HttpStatus.TOO_MANY_REQUESTS]: ErrorCode.RATE_LIMITED,
      [HttpStatus.SERVICE_UNAVAILABLE]: ErrorCode.DEPENDENCY_UNAVAILABLE,
    };

    return statusMap[status] ?? ErrorCode.INTERNAL_ERROR;
  }
}
