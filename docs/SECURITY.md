# VyaparSetu — Security Architecture & Controls

> **Baseline Principle**: Zero trust in client-supplied tenant ownership, role claims, totals, or payment success flags.

---

## 1. Authentication Assumptions & Session Design (Release 1+)

- **Assumed Primary Auth**: Mobile number (`+91` E.164 via `@vyaparsetu/validation`) + 6-digit OTP. _(Open Question Q-02: confirm SMS/WhatsApp provider and whether back-office email/password is needed.)_
- **OTP Storage & Verification**:
  - OTPs are generated via CSPRNG (`node:crypto`), stored hashed with per-challenge salt, expire after a short TTL _(Assumed: 5 minutes)_, and invalidate after 5 failed attempts.
- **OTP Abuse Protection**:
  - Redis sliding-window rate limits per phone number (e.g., max 3 OTPs / 10 min) and per IP/subnet, plus cooldown timers.
- **Sessions**:
  - Short-lived JWT access token _(Assumed: 15 min)_ + opaque refresh token stored as SHA-256 hash in `user_sessions` _(Assumed: 30 days)_ with rotation on refresh and instant server-side revocation on logout or security reset.

---

## 2. Authorization & Tenant Isolation

### 2.1 Merchant Tenant Isolation

- Every merchant-scoped endpoint passes `:merchantId` (`businessId`) in the URL/context and enforces `MerchantTenantGuard`:
  1. Verifies the authenticated `userId` has an `ACTIVE` `MerchantMembership` for `businessId` (and `storeId` if store-scoped).
  2. Checks required permission(s) (`pos:bill`, `khata:record_credit`, `khata:reverse_entry`, `staff:manage`, etc.).
  3. Attaches a verified `MerchantAuthContext` to the request.
- **Database Layer Defense-in-Depth**: Domain services/repositories always filter by `businessId` from `MerchantAuthContext` (never querying a product, sale, or Khata account by primary key `id` alone). Cross-tenant resource probes return `404 NOT_FOUND`.

### 2.2 Family-Member Permission Enforcement

- `FamilyMemberGuard` verifies active membership in `family_members` and checks explicit `FamilyRole` / `FamilyPermission` flags:
  - `HEAD`: Manage members, permissions, approve dependent orders, settle Khata.
  - `DESIGNATED_PAYER`: View all family Khata ledgers with merchants and authorize/initiate Khata settlements.
  - `ADULT_MEMBER`: Place orders and view own purchase activity.
  - `DEPENDENT_MEMBER`: Restricted purchasing subject to family/merchant permissions.

---

## 3. Input Validation, Transport & Error Hygiene (_Active in Release 0_)

- **Helmet**: Security HTTP headers applied globally in [main.ts](file:///Users/panda11/Desktop/vyaparsetu/apps/api/src/main.ts).
- **CORS**: Explicit origin allowlist parsed from `API_CORS_ORIGINS` (validated at startup by `@vyaparsetu/config`).
- **Validation**: `ZodValidationPipe` enforces strict runtime type, format, length, and integer-paise validation.
- **Error Hygiene**: `AllExceptionsFilter` logs internal exceptions server-side with `correlationId` and returns sanitized `ApiErrorResponse` payloads with zero stack traces or SQL details.
- **Log Redaction**: `@vyaparsetu/logger` redacts `authorization`, `cookie`, `password`, `otp`, `token`, `accessToken`, `refreshToken`, `secret`, and `apiKey`.

---

## 4. Payment, File Access & AI Security

- **Webhook Verification (Release 6)**: Raw request body HMAC signature verified with timing-safe comparison (`crypto.timingSafeEqual`) before any payment state update.
- **File Access**: Private merchant KYC docs, invoices, and monthly Khata PDFs stored in private S3/MinIO buckets and served only via short-lived presigned URLs after tenant/family authorization checks.
- **AI Guardrail (Release 9)**: AI components receive only tenant-scoped read-only context and have zero database write credentials or direct access to financial/inventory/order mutation services.

---

## 5. Immutable Audit Logging (`audit_logs`)

All sensitive operations must record an immutable `AuditLog` row (including `actorId`, `actorType`, `merchantId`, `action`, `resourceType`, `resourceId`, `correlationId`, `ipAddress`, `metadata`):

- Authentication anomalies, session revocations, and staff role/permission changes
- Store profile/bank/payout updates
- Manual inventory adjustments and write-offs
- Khata reversals, adjustments, and credit limit changes
- Order cancellations, refunds, and admin/support overrides
