import { z } from 'zod';

export class EnvValidationError extends Error {
  constructor(
    public readonly scope: string,
    public readonly issues: string[],
  ) {
    super(`Invalid environment configuration for ${scope}:\n${issues.join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

const nodeEnvSchema = z.enum(['development', 'test', 'production']).default('development');
const logLevelSchema = z
  .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
  .default('info');

const booleanFromString = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
  })
  .default(false);

const baseServiceSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,
  LOG_PRETTY: booleanFromString,
});

export const databaseEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
});

export const apiEnvSchema = baseServiceSchema.extend({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_CORS_ORIGINS: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
  REDIS_URL: z.string().url('REDIS_URL must be a valid Redis connection URL'),
  APP_VERSION: z.string().min(1).default('0.1.0'),
});

export const workerEnvSchema = baseServiceSchema.extend({
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
  REDIS_URL: z.string().url('REDIS_URL must be a valid Redis connection URL'),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4002),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
  APP_VERSION: z.string().min(1).default('0.1.0'),
});

export const webEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  NEXT_PUBLIC_API_URL: z.string().url().default('http://localhost:4000/api/v1'),
  INTERNAL_API_URL: z.string().url().default('http://localhost:4000/api/v1'),
});

export type DatabaseEnv = z.infer<typeof databaseEnvSchema>;
export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;
export type WebEnv = z.infer<typeof webEnvSchema>;

function parseEnv<TSchema extends z.ZodTypeAny>(
  scope: string,
  schema: TSchema,
  source: Record<string, string | undefined>,
): z.infer<TSchema> {
  const result = schema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'root';
      return `  - ${path}: ${issue.message}`;
    });
    throw new EnvValidationError(scope, issues);
  }
  return result.data;
}

export function loadDatabaseEnv(
  source: Record<string, string | undefined> = process.env,
): DatabaseEnv {
  return parseEnv('database', databaseEnvSchema, source);
}

export function loadApiEnv(source: Record<string, string | undefined> = process.env): ApiEnv {
  return parseEnv('api', apiEnvSchema, source);
}

export function loadWorkerEnv(source: Record<string, string | undefined> = process.env): WorkerEnv {
  return parseEnv('worker', workerEnvSchema, source);
}

export function loadWebEnv(source: Record<string, string | undefined> = process.env): WebEnv {
  return parseEnv('web', webEnvSchema, source);
}

export function parseCorsOrigins(rawOrigins: string): string[] {
  return rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
