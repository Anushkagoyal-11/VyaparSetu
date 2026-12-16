import { parsePhoneNumberFromString } from 'libphonenumber-js';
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

/**
 * Normalizes and validates international E.164 phone numbers, while converting
 * unambiguous 10-digit Indian mobile numbers (or 0-prefixed 11-digit Indian numbers)
 * to +91XXXXXXXXXX using libphonenumber-js.
 */
export function normalizePhoneToE164(rawInput: string): string | null {
  const cleaned = rawInput.trim().replace(/[\s()-]/g, '');
  if (!cleaned) {
    return null;
  }

  if (cleaned.startsWith('+')) {
    const parsed = parsePhoneNumberFromString(cleaned);
    if (!parsed || !parsed.isValid()) {
      return null;
    }
    return parsed.number;
  }

  // Only treat national input without '+' as Indian mobile when unambiguous (10-digit [6-9]... or 0-prefixed 11-digit)
  if (/^(0?[6-9][0-9]{9})$/.test(cleaned)) {
    const parsed = parsePhoneNumberFromString(cleaned, 'IN');
    if (!parsed || !parsed.isValid()) {
      return null;
    }
    return parsed.number;
  }

  return null;
}

export const phoneE164Schema = z
  .string()
  .trim()
  .transform((raw, ctx) => {
    const normalized = normalizePhoneToE164(raw);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Must be a valid E.164 phone number (e.g. +919876543210, +14155552671) or 10-digit Indian mobile number',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const indianPhoneSchema = z
  .string()
  .trim()
  .transform((raw, ctx) => {
    const normalized = normalizePhoneToE164(raw);
    if (!normalized || !/^\+91[6-9][0-9]{9}$/.test(normalized)) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Must be a valid Indian mobile number (+91 followed by 10 digits starting with 6-9)',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Must be a valid email address')
  .max(254, 'Email must be at most 254 characters');

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, 'OTP must be a 6-digit numeric code');

export const otpPurposeSchema = z.enum(['LOGIN_OR_REGISTER']);

export const fullNameSchema = z
  .string()
  .trim()
  .min(1, 'Name cannot be empty')
  .max(120, 'Name must be at most 120 characters');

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
