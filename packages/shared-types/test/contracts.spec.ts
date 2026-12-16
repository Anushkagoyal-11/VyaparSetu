import {
  ErrorCode,
  FAMILY_PERMISSIONS,
  MERCHANT_PERMISSIONS,
  MerchantRole,
  resolveEffectiveMerchantPermissions,
} from '../src';

describe('shared-types contracts', () => {
  it('exposes canonical error codes and permission catalogs', () => {
    expect(ErrorCode.IDEMPOTENCY_CONFLICT).toBe('IDEMPOTENCY_CONFLICT');
    expect(MerchantRole.OWNER).toBe('OWNER');
    expect(MERCHANT_PERMISSIONS).toContain('BUSINESS_UPDATE');
    expect(MERCHANT_PERMISSIONS).toContain('khata:reverse_entry');
    expect(FAMILY_PERMISSIONS).toContain('khata:initiate_payment');
  });

  it('resolves role defaults vs explicit empty and custom permission overrides', () => {
    expect(resolveEffectiveMerchantPermissions(MerchantRole.OWNER, null)).toEqual([
      'BUSINESS_READ',
      'BUSINESS_UPDATE',
      'STORE_CREATE',
      'STORE_READ',
      'STORE_UPDATE',
    ]);
    expect(resolveEffectiveMerchantPermissions(MerchantRole.STAFF, undefined)).toEqual([
      'BUSINESS_READ',
      'STORE_READ',
    ]);
    expect(resolveEffectiveMerchantPermissions(MerchantRole.ADMIN, [])).toEqual([]);
    expect(
      resolveEffectiveMerchantPermissions(MerchantRole.STAFF, [
        'STORE_READ',
        'STORE_READ',
        'FUTURE_UNKNOWN_CAPABILITY',
      ]),
    ).toEqual(['STORE_READ']);
  });
});
