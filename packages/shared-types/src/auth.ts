import { type MerchantPermission, type MerchantRole, type PlatformRole } from './roles';

export interface AuthUserDto {
  id: string;
  phoneE164: string;
  email: string | null;
  fullName: string | null;
  platformRole: PlatformRole;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
}

export interface AuthMembershipSummary {
  id: string;
  businessId: string;
  businessTradeName: string;
  storeId: string | null;
  role: MerchantRole;
  permissions: MerchantPermission[];
  status: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
}

export interface AuthMeResponse {
  user: AuthUserDto;
  sessionId: string;
  memberships: AuthMembershipSummary[];
}

export interface OtpRequestResponse {
  accepted: true;
  cooldownSeconds: number;
  expiresInSeconds: number;
}

export interface OtpVerifyResponse {
  user: AuthUserDto;
  sessionId: string;
}

export interface CsrfTokenResponse {
  csrfToken: string;
}
