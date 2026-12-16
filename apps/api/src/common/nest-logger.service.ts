import { type LoggerService } from '@nestjs/common';
import { type AppLogger } from '@vyaparsetu/logger';

export class NestPinoLogger implements LoggerService {
  constructor(private readonly logger: AppLogger) {}

  log(message: unknown, context?: string): void {
    this.logger.info({ context }, this.stringify(message));
  }

  error(message: unknown, trace?: string, context?: string): void {
    this.logger.error({ context, trace }, this.stringify(message));
  }

  warn(message: unknown, context?: string): void {
    this.logger.warn({ context }, this.stringify(message));
  }

  debug(message: unknown, context?: string): void {
    this.logger.debug({ context }, this.stringify(message));
  }

  verbose(message: unknown, context?: string): void {
    this.logger.trace({ context }, this.stringify(message));
  }

  private stringify(message: unknown): string {
    if (typeof message === 'string') {
      return message;
    }
    if (message instanceof Error) {
      return message.message;
    }
    return JSON.stringify(message);
  }
}
