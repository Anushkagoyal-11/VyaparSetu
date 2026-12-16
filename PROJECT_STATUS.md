# VyaparSetu — Project Status Report

> **Last Updated**: 2026-12-16
> **Repository**: `/Users/panda11/Desktop/vyaparsetu` (`origin`: `https://github.com/Anushkagoyal-11/VyaparSetu.git`)
> **Verified M1 Baseline Commit**: `95e02c9d52163308554a6c21cab17b07a62c7383` (`95e02c9` on `main`)
> **Current Phase**: **M2 Phase 1 — Identity Foundation Implemented (Awaiting Review & Approval Before Phase 2)**

---

## 1. M2 Phase 1 — Changes Implemented

1. **M0 / M2 Architecture & Design Documentation Updated** (reflecting approved Phase 0 decisions & 4 refinements):
   - Updated [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md), [docs/ER_DIAGRAM.md](./docs/ER_DIAGRAM.md), [docs/SYSTEM_DESIGN.md](./docs/SYSTEM_DESIGN.md), [docs/ARCHITECTURE_DECISIONS.md](./docs/ARCHITECTURE_DECISIONS.md) (`AD-10`, `AD-14`, `AD-18`, `AD-19`), [docs/API_SPECIFICATION.md](./docs/API_SPECIFICATION.md), [docs/SECURITY.md](./docs/SECURITY.md), [docs/TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md), and [docs/IMPLEMENTATION_ROADMAP.md](./docs/IMPLEMENTATION_ROADMAP.md).
   - Documented phone-first OTP identity, persisted delivery lifecycle + outbox retry, `ROLE_DEFAULT_PERMISSIONS` vs explicit membership permission overrides, refresh token concurrency (`FOR UPDATE OF rt, us`), and Phase 3 sequencing for `vyapar_app` + PostgreSQL `FORCE ROW LEVEL SECURITY` (RLS NOT activated yet in Phase 1).

2. **Shared Packages Updated**:
   - `@vyaparsetu/validation` ([packages/validation/src/index.ts](./packages/validation/src/index.ts)): Added `libphonenumber-js` normalization (`normalizePhoneToE164`, `phoneE164Schema`, `indianPhoneSchema`, `emailSchema`, `otpCodeSchema`, `otpPurposeSchema`, `fullNameSchema`).
   - `@vyaparsetu/shared-types` ([packages/shared-types/src/auth.ts](./packages/shared-types/src/auth.ts), [packages/shared-types/src/roles.ts](./packages/shared-types/src/roles.ts)): Added Phase 1 auth DTO contracts and `MerchantRole` + `M2_ACTIVE_PERMISSIONS` + `ROLE_DEFAULT_PERMISSIONS` + `resolveEffectiveMerchantPermissions`.
   - `@vyaparsetu/config` ([packages/config/src/index.ts](./packages/config/src/index.ts)): Added JWT access token, HMAC OTP, AES-256-GCM outbox encryption, OTP provider (`dev_console` non-prod / `unconfigured` prod fail-closed), and cookie/CSRF configuration with production fail-fast validation. Updated `.env.example`, `apps/api/.env.example`, and `apps/worker/.env.example`.

3. **Database Schema & Additive Migration (`20261216000000_m2_phase1_identity_sessions`)**:
   - Extended [packages/database/prisma/schema.prisma](./packages/database/prisma/schema.prisma) with `PlatformRole`, `UserStatus`, `OtpPurpose`, `OtpDeliveryStatus`, `SessionStatus`, `User`, `OtpChallenge`, `UserSession`, and `RefreshToken`.
   - Created [20261216000000_m2_phase1_identity_sessions/migration.sql](./packages/database/prisma/migrations/20261216000000_m2_phase1_identity_sessions/migration.sql) preserving M1 `20261210000000_init_foundation` intact, adding CHECK constraints, partial unique indexes (`users_email_lower_key`, `otp_challenges_active_phone_purpose_key`), composite FK `(user_id, session_id) -> user_sessions`, and `audit_logs_append_only_trg` immutability trigger.

4. **API Identity & Session Modules (`apps/api`)**:
   - `AuditModule` / `AuditService` ([apps/api/src/modules/audit/audit.service.ts](./apps/api/src/modules/audit/audit.service.ts)): Append-only audit recording supporting transaction clients and correlation IDs.
   - `AuthModule` ([apps/api/src/modules/auth/](./apps/api/src/modules/auth/)):
     - `GET /api/v1/auth/csrf`, `POST /api/v1/auth/otp/request`, `POST /api/v1/auth/otp/verify`, `POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`.
     - OTP delivery reliability: DB transaction commits hashed `OtpChallenge` + AES-256-GCM encrypted `OutboxEvent`; external provider runs strictly outside TX; transient failures mark `FAILED` and enqueue BullMQ `otp-delivery` retry without rollback; plaintext OTP never logged or exposed.
     - Session security: `HttpOnly` `vs_access` (`/api`) + `vs_refresh` (`/api/v1/auth`), double-submit `vs_csrf` + `X-CSRF-Token`, `JwtAuthGuard` checking session `ACTIVE` + expiry + `users.token_version`, `SELECT ... FOR UPDATE OF rt, us` refresh rotation, and `COMPROMISED` revocation on token reuse.

5. **Worker OTP Retry Processor (`apps/worker`)**:
   - Added [apps/worker/src/queues/otp-delivery.processor.ts](./apps/worker/src/queues/otp-delivery.processor.ts) wired into [apps/worker/src/main.ts](./apps/worker/src/main.ts) on queue `otp-delivery`. Safely aborts and scrubs outbox payloads (`SKIPPED` / `FAILED`) if the challenge is consumed, invalidated, or expired before retry.

6. **CI Pipeline (`test:integration:pg`)**:
   - Added real PostgreSQL + Redis integration suites [apps/api/test/integration/auth.pg-spec.ts](./apps/api/test/integration/auth.pg-spec.ts) and [apps/worker/test/integration/otp-delivery.pg-spec.ts](./apps/worker/test/integration/otp-delivery.pg-spec.ts) (`pnpm test:integration:pg`), wired into [.github/workflows/ci.yml](./.github/workflows/ci.yml) alongside `pnpm db:migrate:deploy`.

---

## 2. Commands Executed & Actual Pass/Fail Results

| Command                                                                   | Outcome     | Observed Result                                                                                                                                                                                              |
| ------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm db:generate && DATABASE_URL=... prisma validate`                    | **PASSED**  | Prisma Client generated (`v6.19.3`) and `schema.prisma` validated cleanly.                                                                                                                                   |
| `pnpm format:check`                                                       | **PASSED**  | All matched workspace files pass Prettier style check.                                                                                                                                                       |
| `CI=1 pnpm lint`                                                          | **PASSED**  | `14/14` Turborepo tasks passed across all 8 packages/apps (`0` errors).                                                                                                                                      |
| `CI=1 pnpm typecheck`                                                     | **PASSED**  | `14/14` Turborepo tasks passed strict TypeScript checking.                                                                                                                                                   |
| `CI=1 pnpm test --force`                                                  | **PASSED**  | `14/14` unit test tasks passed: `config` (`3`), `database` (`2` mocked `$queryRaw`), `logger` (`1`), `shared-types` (`2`), `validation` (`4`), `api` (`22`), `worker` (`5`), `web` (`1`) — `40` tests total. |
| `CI=1 pnpm test:integration`                                              | **PASSED**  | `apps/api/test/integration/app.e2e-spec.ts`: `4/4` tests passed (`supertest` HTTP envelope checks with mocked backing services).                                                                             |
| `CI=1 pnpm build`                                                         | **PASSED**  | `9/9` Turborepo build tasks succeeded (`packages/*`, `api`, `worker`, `web`).                                                                                                                                |
| `pnpm test:e2e`                                                           | **PASSED**  | `1/1` Playwright E2E test passed against built Next.js server.                                                                                                                                               |
| `node scripts/check-env.mjs`                                              | **PASSED**  | All required `.env.example` templates verified present.                                                                                                                                                      |
| `pnpm db:migrate:deploy` & `pnpm test:integration:pg` (`auth.pg-spec.ts`) | **BLOCKED** | `docker`, `psql`, and `redis-server` are not installed on this local macOS host (`localhost:5432` & `localhost:6379` unavailable). Automated in GitHub Actions CI upon approved push.                        |

---

## 3. Known Limitations & Remaining Blockers

1. **Real PostgreSQL & Redis Verification Pending CI / Local Runtime**:
   - `20261216000000_m2_phase1_identity_sessions` SQL migration and `auth.pg-spec.ts` (real PG unique/email constraints, `FOR UPDATE` concurrent refresh race, `COMPROMISED` reuse detection, Redis rate limiting) are implemented and wired into `.github/workflows/ci.yml`, but could not execute locally because Docker, PostgreSQL, and Redis are absent on this host.
2. **OTP Delivery Provider**:
   - Non-production defaults use `DevConsoleOtpDeliveryProvider` (simulated stub that never logs plaintext OTPs). Production defaults fail closed (`UnconfiguredOtpDeliveryProvider`) until a real SMS/WhatsApp adapter is integrated in a later release.
3. **RLS Deferred to Phase 3**:
   - `vyapar_app` role and `FORCE ROW LEVEL SECURITY` policies are NOT yet activated (`Phase 3`), matching the approved sequencing decision.

---

## 4. Exact Next Engineering Task (Awaiting Your Approval)

1. Approve pushing this Phase 1 commit to `main` so GitHub Actions CI verifies live `pnpm db:migrate:deploy` and `pnpm test:integration:pg` against PostgreSQL 16 + PostGIS + Redis 7.4.
2. Upon Phase 1 approval, proceed to **M2 Phase 2 — Business & Store Foundation** (`businesses`, `stores`, optional PostGIS `location`, `merchant_memberships`, atomic business + `OWNER` creation, and transactional database integration tests).
