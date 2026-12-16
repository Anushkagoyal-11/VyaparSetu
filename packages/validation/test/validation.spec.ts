import {
  emailSchema,
  idempotencyKeySchema,
  indianPhoneSchema,
  indianPincodeSchema,
  otpCodeSchema,
  paginationQuerySchema,
  phoneE164Schema,
  positivePaiseSchema,
} from '../src';

describe('@vyaparsetu/validation', () => {
  it('normalizes valid Indian mobile numbers to E.164', () => {
    expect(indianPhoneSchema.parse('9876543210')).toBe('+919876543210');
    expect(indianPhoneSchema.parse('098765-43210')).toBe('+919876543210');
    expect(indianPhoneSchema.parse('+91 98765 43210')).toBe('+919876543210');
  });

  it('supports valid international E.164 and rejects invalid phone numbers', () => {
    expect(phoneE164Schema.parse('9876543210')).toBe('+919876543210');
    expect(phoneE164Schema.parse('+1 415 555 2671')).toBe('+14155552671');
    expect(phoneE164Schema.parse('+44 7911 123456')).toBe('+447911123456');
    expect(() => phoneE164Schema.parse('1234567890')).toThrow();
    expect(() => phoneE164Schema.parse('+910000000000')).toThrow();
    expect(() => phoneE164Schema.parse('+9112345')).toThrow();
    expect(() => indianPhoneSchema.parse('+14155552671')).toThrow();
  });

  it('normalizes email addresses and validates OTP codes and PIN codes', () => {
    expect(emailSchema.parse('  Owner@VyaparSetu.IN ')).toBe('owner@vyaparsetu.in');
    expect(() => emailSchema.parse('not-an-email')).toThrow();
    expect(otpCodeSchema.parse(' 042918 ')).toBe('042918');
    expect(() => otpCodeSchema.parse('12ab56')).toThrow();
    expect(() => indianPincodeSchema.parse('012345')).toThrow();
    expect(indianPincodeSchema.parse('560001')).toBe('560001');
  });

  it('validates pagination, idempotency keys, and integer paise amounts', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ page: 1, limit: 20 });
    expect(() => paginationQuerySchema.parse({ limit: 500 })).toThrow();
    expect(idempotencyKeySchema.parse('pos-bill-0192a8bc-1234')).toBe('pos-bill-0192a8bc-1234');
    expect(() => positivePaiseSchema.parse(12.5)).toThrow();
  });
});
