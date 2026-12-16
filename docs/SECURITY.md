# VyaparSetu — Security Architecture & Controls

> **Baseline Principle**: Zero trust in client-supplied tenant ownership, role claims, totals, or payment success flags.

---

## 1. Authentication & Session Design (M2 Phase 1)

- **Phone-First Identity**: Required unique normalized `phone_e164` validated via `libphonenumber-js` (accepts international E.164 numbers and normalizes unambiguous 10-digit Indian mobile numbers to `+91`). Optional `email` is trimmed/lowercased and unique when non-null. No `password_hash` in M2.
- **OTP Storage, Delivery & Verification**:
  - OTPs are generated via CSPRNG (`crypto.randomInt`), stored as per-challenge salted HMAC-SHA256 digests (`otp_salt` + `otp_hash`), expire after `5 minutes`, and invalidate after `5` failed attempts.
  - **Persisted Delivery Lifecycle**: `POST /auth/otp/request` commits `otp_challenges` (`delivery_status = 'PENDING'`) + an `outbox_events` entry containing an AES-256-GCM encrypted short-lived OTP payload (`OTP_DELIVERY_ENCRYPTION_KEY`), then dispatches via `OtpDeliveryProvider` outside the DB transaction. Failed sends retry via BullMQ/worker only while the challenge remains active and unexpired, and encrypted payloads are scrubbed on completion/expiry. Plaintext OTPs are never logged or returned in production API responses.
  - **OTP Abuse Protection**: Redis sliding-window rate limits per phone and per IP, `60s` resend cooldown, and `SELECT ... FOR UPDATE` row locking during verification.
- **Sessions, Cookies & CSRF**:
  - Short-lived JWT access token (`15m`, `vs_access`) + opaque rotating refresh token (`30d`, `vs_refresh`, SHA-256 `token_hash` in `refresh_tokens`, narrow `Path=/api/v1/auth`).
  - Both tokens stored in `HttpOnly`, `Secure` (production), configurable `SameSite` cookies (never `localStorage`).
  - Double-submit `vs_csrf` cookie paired with `X-CSRF-Token` header verified on all cookie-authenticated state-changing requests (`POST`, `PATCH`, `PUT`, `DELETE`).
  - Strict single-use rotation (`SELECT ... FOR UPDATE` on `refresh_tokens` + `user_sessions`): any replay of a used/revoked token marks `user_sessions.status = 'COMPROMISED'`, revokes all tokens in that session, writes an `audit_logs` alert, clears auth cookies, and returns `401`.
  - **Required Phase 4 Frontend Multi-Tab & Single-Flight Refresh Contract _(Explicit Phase 4 Dependency — No UI Implemented in Phase 1)_**:
    1. **One Shared In-Flight Refresh Operation**: The web API client must maintain a single module-scoped in-flight `refreshPromise` per tab so concurrent `401` responses share one `POST /api/v1/auth/refresh` request instead of triggering racing token rotations.
    2. **Cross-Tab Browser Coordination**: Refresh execution must acquire a browser-wide lock via `navigator.locks.request('vs-auth-refresh', ...)` (with `BroadcastChannel` coordination and never storing tokens in `localStorage`). A waiting tab must re-read `/api/v1/auth/me` or retry with the newly rotated `vs_access`/`vs_csrf` cookies once the lock releases, rather than submitting a stale pre-rotation refresh cookie.
    3. **Queued API Requests on `401`**: Any simultaneous API calls receiving `401` during an active refresh must await the shared coordinated refresh result, retry the original request at most once on success, and never issue recursive refresh calls if the retry still fails.
    4. **Genuine Failure & Reuse-Detection Handling**: When `POST /api/v1/auth/refresh` returns `401`/`403` (expired session, revoked session, or `COMPROMISED` reuse detection where the backend clears `vs_access`, `vs_refresh`, and `vs_csrf`), the client must halt retries, clear local in-memory auth state, broadcast `AUTH_SESSION_ENDED` across tabs via `BroadcastChannel`, and redirect to the login page with an explicit notice (`Session expired or revoked for security; please sign in again`).

---

## 2. Authorization & Tenant Isolation

### 2.1 Merchant Tenant Isolation & Permission Semantics

- **Roles & Capabilities**: `MerchantRole` supports `OWNER`, `ADMIN`, `MANAGER`, `STAFF`, plus M0-compatible `CASHIER` and `INVENTORY_CLERK`. Active M2 capabilities are `BUSINESS_READ`, `BUSINESS_UPDATE`, `STORE_CREATE`, `STORE_READ`, and `STORE_UPDATE` (M0 colon aliases/future capabilities remain extensible).
- **Role-Derived Defaults vs. Explicit Membership Grants**:
  - When `merchant_memberships.permissions` is `NULL`, effective permissions resolve from `ROLE_DEFAULT_PERMISSIONS[role]`.
  - When `merchant_memberships.permissions` is a non-null JSON array (including `[]`), explicit grants override role defaults (`[]` grants zero capabilities; unknown future strings are ignored safely).
- **Four-Layer Isolation (M2 Phases 2–3)**:
  1. `JwtAuthGuard` verifies `vs_access`, session `ACTIVE` status, and `users.token_version`.
  2. `MerchantTenantGuard` derives `businessId` solely from route `:businessId` (never request payload), verifies an `ACTIVE` `MerchantMembership`, checks required capabilities, and fails closed (`403`/`404`).
  3. Domain repositories enforce `where: { businessId }` on every query/mutation.
  4. PostgreSQL composite `MATCH SIMPLE` FKs (`ON DELETE RESTRICT`) + **Phase 3** `vyapar_app` (`NOBYPASSRLS`) `FORCE ROW LEVEL SECURITY` using transaction-local `set_config('app.current_business_id', ..., true)`. _(Note: RLS is NOT activated until Phase 3 introduces `vyapar_app`, policies, and the transaction wrapper together.)_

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
