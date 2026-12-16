import {
  idempotencyKeySchema,
  indianPhoneSchema,
  indianPincodeSchema,
  paginationQuerySchema,
  positivePaiseSchema,
} from '../src';

describe('@vyaparsetu/validation', () => {
  it('normalizes valid Indian mobile numbers to E.164', () => {
    expect(indianPhoneSchema.parse('9876543210')).toBe('+919876543210');
    expect(indianPhoneSchema.parse('098765-43210')).toBe('+919876543210');
    expect(indianPhoneSchema.parse('+91 98765 43210')).toBe('+919876543210');
  });

  it('rejects invalid Indian mobile numbers and PIN codes', () => {
    expect(() => indianPhoneSchema.parse('1234567890')).toThrow();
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
