export enum PlatformRole {
  PLATFORM_ADMIN = 'PLATFORM_ADMIN',
  SUPPORT_AGENT = 'SUPPORT_AGENT',
  CUSTOMER = 'CUSTOMER',
}

export enum MerchantRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MANAGER = 'MANAGER',
  STAFF = 'STAFF',
  CASHIER = 'CASHIER',
  INVENTORY_CLERK = 'INVENTORY_CLERK',
}

export enum FamilyRole {
  HEAD = 'HEAD',
  DESIGNATED_PAYER = 'DESIGNATED_PAYER',
  ADULT_MEMBER = 'ADULT_MEMBER',
  DEPENDENT_MEMBER = 'DEPENDENT_MEMBER',
}

export const M2_ACTIVE_PERMISSIONS = [
  'BUSINESS_READ',
  'BUSINESS_UPDATE',
  'STORE_CREATE',
  'STORE_READ',
  'STORE_UPDATE',
] as const;

export const M2_RESERVED_PERMISSIONS = ['MEMBER_INVITE', 'MEMBER_MANAGE'] as const;

export const LEGACY_M0_PERMISSIONS = [
  'store:read',
  'store:write',
  'catalogue:read',
  'catalogue:write',
  'inventory:adjust',
  'pos:bill',
  'khata:read',
  'khata:record_credit',
  'khata:record_payment',
  'khata:reverse_entry',
  'staff:manage',
  'reports:read',
] as const;

export const MERCHANT_PERMISSIONS = [
  ...M2_ACTIVE_PERMISSIONS,
  ...M2_RESERVED_PERMISSIONS,
  ...LEGACY_M0_PERMISSIONS,
] as const;

export type MerchantPermission = (typeof MERCHANT_PERMISSIONS)[number];

const MERCHANT_PERMISSION_SET = new Set<string>(MERCHANT_PERMISSIONS);

/**
 * Default capability grants when a MerchantMembership row leaves `permissions` as NULL.
 * Explicit non-null arrays on a membership (including `[]`) override these defaults.
 */
export const ROLE_DEFAULT_PERMISSIONS: Record<MerchantRole, readonly MerchantPermission[]> = {
  [MerchantRole.OWNER]: [
    'BUSINESS_READ',
    'BUSINESS_UPDATE',
    'STORE_CREATE',
    'STORE_READ',
    'STORE_UPDATE',
  ],
  [MerchantRole.ADMIN]: [
    'BUSINESS_READ',
    'BUSINESS_UPDATE',
    'STORE_CREATE',
    'STORE_READ',
    'STORE_UPDATE',
  ],
  [MerchantRole.MANAGER]: ['BUSINESS_READ', 'STORE_READ', 'STORE_UPDATE'],
  [MerchantRole.STAFF]: ['BUSINESS_READ', 'STORE_READ'],
  [MerchantRole.CASHIER]: ['BUSINESS_READ', 'STORE_READ', 'pos:bill', 'khata:read'],
  [MerchantRole.INVENTORY_CLERK]: [
    'BUSINESS_READ',
    'STORE_READ',
    'catalogue:read',
    'inventory:adjust',
  ],
};

/**
 * Resolves effective capabilities for a membership:
 * - `explicitGrants == null` -> role-derived default permissions
 * - `explicitGrants` is an array (including `[]`) -> explicit subset override
 * Unknown future permission strings are safely ignored.
 */
export function resolveEffectiveMerchantPermissions(
  role: MerchantRole,
  explicitGrants: readonly string[] | null | undefined,
): MerchantPermission[] {
  if (explicitGrants == null) {
    return [...(ROLE_DEFAULT_PERMISSIONS[role] ?? [])];
  }

  const deduped = new Set<MerchantPermission>();
  for (const grant of explicitGrants) {
    if (MERCHANT_PERMISSION_SET.has(grant)) {
      deduped.add(grant as MerchantPermission);
    }
  }
  return [...deduped];
}

export const FAMILY_PERMISSIONS = [
  'family:read',
  'family:manage_members',
  'khata:view_ledger',
  'khata:initiate_payment',
  'order:place',
  'order:approve',
] as const;

export type FamilyPermission = (typeof FAMILY_PERMISSIONS)[number];
