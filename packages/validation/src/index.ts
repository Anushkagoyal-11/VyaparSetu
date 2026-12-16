import { z } from 'zod';

export const uuidSchema = z.string().uuid('Must be a valid UUID');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQueryInput = z.infer<typeof paginationQuerySchema>;

export const indianPincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9][0-9]{5}$/, 'Must be a valid 6-digit Indian PIN code');

export const indianPhoneSchema = z
  .string()
  .trim()
  .transform((raw) => raw.replace(/[\s-]/g, ''))
  .transform((cleaned) => {
    if (/^[6-9][0-9]{9}$/.test(cleaned)) {
      return `+91${cleaned}`;
    }
    if (/^0[6-9][0-9]{9}$/.test(cleaned)) {
      return `+91${cleaned.slice(1)}`;
    }
    if (/^91[6-9][0-9]{9}$/.test(cleaned)) {
      return `+${cleaned}`;
    }
    return cleaned;
  })
  .refine((val) => /^\+91[6-9][0-9]{9}$/.test(val), {
    message: 'Must be a valid Indian mobile number (+91 followed by 10 digits starting with 6-9)',
  });

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key must be at least 8 characters')
  .max(128, 'Idempotency key must be at most 128 characters')
  .regex(/^[a-zA-Z0-9_.:-]+$/, 'Idempotency key contains unsupported characters');

export const nonNegativePaiseSchema = z
  .number()
  .int('Monetary amount must be an integer in paise')
  .min(0, 'Monetary amount cannot be negative');

export const positivePaiseSchema = z
  .number()
  .int('Monetary amount must be an integer in paise')
  .min(1, 'Monetary amount must be at least 1 paisa');
