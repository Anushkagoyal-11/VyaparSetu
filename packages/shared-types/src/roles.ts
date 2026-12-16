export enum PlatformRole {
  PLATFORM_ADMIN = 'PLATFORM_ADMIN',
  SUPPORT_AGENT = 'SUPPORT_AGENT',
  CUSTOMER = 'CUSTOMER',
}

export enum MerchantRole {
  OWNER = 'OWNER',
  MANAGER = 'MANAGER',
  CASHIER = 'CASHIER',
  INVENTORY_CLERK = 'INVENTORY_CLERK',
}

export enum FamilyRole {
  HEAD = 'HEAD',
  DESIGNATED_PAYER = 'DESIGNATED_PAYER',
  ADULT_MEMBER = 'ADULT_MEMBER',
  DEPENDENT_MEMBER = 'DEPENDENT_MEMBER',
}

export const MERCHANT_PERMISSIONS = [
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

export type MerchantPermission = (typeof MERCHANT_PERMISSIONS)[number];

export const FAMILY_PERMISSIONS = [
  'family:read',
  'family:manage_members',
  'khata:view_ledger',
  'khata:initiate_payment',
  'order:place',
  'order:approve',
] as const;

export type FamilyPermission = (typeof FAMILY_PERMISSIONS)[number];
