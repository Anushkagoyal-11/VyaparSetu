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

const optionalBooleanFromString = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
  })
  .optional();

const baseServiceSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,
  LOG_PRETTY: booleanFromString,
});

const DEV_ONLY_JWT_SECRET = 'vyaparsetu-dev-only-jwt-secret-change-in-production-32bytes';
const DEV_ONLY_OTP_HMAC_SECRET = 'vyaparsetu-dev-only-otp-hmac-secret-change-in-prod-32bytes';
const DEV_ONLY_OTP_ENC_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

export const databaseEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
});

const rawApiEnvSchema = baseServiceSchema.extend({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_CORS_ORIGINS: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
  REDIS_URL: z.string().url('REDIS_URL must be a valid Redis connection URL'),
  APP_VERSION: z.string().min(1).default('0.1.0'),
  JWT_ACCESS_SECRET: z.string().min(32).optional(),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  OTP_HMAC_SECRET: z.string().min(32).optional(),
  OTP_DELIVERY_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional(),
  OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(10).max(300).default(60),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(10).default(5),
  OTP_DELIVERY_PROVIDER: z.enum(['dev_console', 'unconfigured']).optional(),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  COOKIE_DOMAIN: z.string().trim().min(1).optional(),
  COOKIE_SECURE: optionalBooleanFromString,
});

export const apiEnvSchema = rawApiEnvSchema
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production') {
      if (!data.JWT_ACCESS_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: 'JWT_ACCESS_SECRET (min 32 chars) is required in production',
        });
      }
      if (!data.OTP_HMAC_SECRET) {
        ctx.addIssue({
          code: 'custom',
          path: ['OTP_HMAC_SECRET'],
          message: 'OTP_HMAC_SECRET (min 32 chars) is required in production',
        });
      }
      if (!data.OTP_DELIVERY_ENCRYPTION_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['OTP_DELIVERY_ENCRYPTION_KEY'],
          message:
            'OTP_DELIVERY_ENCRYPTION_KEY (64-hex-char 256-bit key) is required in production',
        });
      }
      if (data.COOKIE_SAMESITE === 'none' && data.COOKIE_SECURE === false) {
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: 'COOKIE_SECURE cannot be false when COOKIE_SAMESITE=none',
        });
      }
    }
  })
  .transform((data) => ({
    ...data,
    JWT_ACCESS_SECRET: data.JWT_ACCESS_SECRET ?? DEV_ONLY_JWT_SECRET,
    OTP_HMAC_SECRET: data.OTP_HMAC_SECRET ?? DEV_ONLY_OTP_HMAC_SECRET,
    OTP_DELIVERY_ENCRYPTION_KEY: data.OTP_DELIVERY_ENCRYPTION_KEY ?? DEV_ONLY_OTP_ENC_KEY,
    OTP_DELIVERY_PROVIDER:
      data.OTP_DELIVERY_PROVIDER ??
      (data.NODE_ENV === 'production' ? 'unconfigured' : 'dev_console'),
    COOKIE_SECURE: data.COOKIE_SECURE ?? data.NODE_ENV === 'production',
  }));

export const workerEnvSchema = baseServiceSchema
  .extend({
    DATABASE_URL: z.string().url('DATABASE_URL must be a valid PostgreSQL connection URL'),
    REDIS_URL: z.string().url('REDIS_URL must be a valid Redis connection URL'),
    WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(4002),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
    APP_VERSION: z.string().min(1).default('0.1.0'),
    OTP_DELIVERY_ENCRYPTION_KEY: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/)
      .optional(),
    OTP_DELIVERY_PROVIDER: z.enum(['dev_console', 'unconfigured']).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && !data.OTP_DELIVERY_ENCRYPTION_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_DELIVERY_ENCRYPTION_KEY'],
        message: 'OTP_DELIVERY_ENCRYPTION_KEY is required in production',
      });
    }
  })
  .transform((data) => ({
    ...data,
    OTP_DELIVERY_ENCRYPTION_KEY: data.OTP_DELIVERY_ENCRYPTION_KEY ?? DEV_ONLY_OTP_ENC_KEY,
    OTP_DELIVERY_PROVIDER:
      data.OTP_DELIVERY_PROVIDER ??
      (data.NODE_ENV === 'production' ? 'unconfigured' : 'dev_console'),
  }));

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
