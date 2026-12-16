import { ErrorCode, FAMILY_PERMISSIONS, MERCHANT_PERMISSIONS, MerchantRole } from '../src';

describe('shared-types contracts', () => {
  it('exposes canonical error codes and permission catalogs', () => {
    expect(ErrorCode.IDEMPOTENCY_CONFLICT).toBe('IDEMPOTENCY_CONFLICT');
    expect(MerchantRole.OWNER).toBe('OWNER');
    expect(MERCHANT_PERMISSIONS).toContain('khata:reverse_entry');
    expect(FAMILY_PERMISSIONS).toContain('khata:initiate_payment');
  });
});
