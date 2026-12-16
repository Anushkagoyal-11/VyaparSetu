import { AsyncLocalStorage } from 'node:async_hooks';
import pino, { type DestinationStream, type Logger, type LoggerOptions } from 'pino';

export interface CorrelationContext {
  correlationId: string;
  merchantId?: string;
  actorId?: string;
}

const correlationStorage = new AsyncLocalStorage<CorrelationContext>();

export function runWithCorrelationContext<T>(context: CorrelationContext, fn: () => T): T {
  return correlationStorage.run(context, fn);
}

export function getCorrelationContext(): CorrelationContext | undefined {
  return correlationStorage.getStore();
}

export function getCorrelationId(): string | undefined {
  return correlationStorage.getStore()?.correlationId;
}

export interface CreateLoggerOptions {
  service: string;
  level?: string;
  pretty?: boolean;
  destination?: DestinationStream;
}

const DEFAULT_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'password',
  'otp',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'apiKey',
  '*.password',
  '*.otp',
  '*.token',
  '*.secret',
  '*.apiKey',
];

export function createLogger(options: CreateLoggerOptions): Logger {
  const pinoOptions: LoggerOptions = {
    level: options.level ?? 'info',
    base: {
      service: options.service,
    },
    redact: {
      paths: DEFAULT_REDACT_PATHS,
      censor: '[REDACTED]',
    },
    mixin() {
      const ctx = getCorrelationContext();
      if (!ctx) {
        return {};
      }
      return {
        correlationId: ctx.correlationId,
        ...(ctx.merchantId ? { merchantId: ctx.merchantId } : {}),
        ...(ctx.actorId ? { actorId: ctx.actorId } : {}),
      };
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(options.pretty && !options.destination
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  };

  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}

export type AppLogger = Logger;
