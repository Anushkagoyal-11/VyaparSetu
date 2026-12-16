# VyaparSetu — Project Status Report

> **Last Updated**: 2026-12-16  
> **Repository**: `/Users/panda11/Desktop/vyaparsetu` (`origin`: `https://github.com/Anushkagoyal-11/VyaparSetu.git`)  
> **Baseline Commit**: `5f326176285e1c7771c11dabc385df4014fa91c1` (`5f32617` on `main`)  
> **Current Phase**: M1 Foundation Hygiene & CI Race Fix Complete (Local Docker / PostgreSQL runtime remains pending host Docker setup)

---

## 1. Changes Implemented (M1 Hygiene & Verification Pass)

1. **Documentation Layout Restored**:
   - Restored `SYSTEM_DESIGN.md` -> [docs/SYSTEM_DESIGN.md](./docs/SYSTEM_DESIGN.md) and `ARCHITECTURE_DECISIONS.md` -> [docs/ARCHITECTURE_DECISIONS.md](./docs/ARCHITECTURE_DECISIONS.md), preserving all database-review and VyaparSetu Intelligence additions.
   - Removed duplicate root copies (`./ER_DIAGRAM.md`, `./FINANCIAL_RULES.md`) while keeping authoritative copies in [docs/ER_DIAGRAM.md](./docs/ER_DIAGRAM.md) and [docs/FINANCIAL_RULES.md](./docs/FINANCIAL_RULES.md).
   - Updated cross-references in [README.md](./README.md), [docs/SYSTEM_DESIGN.md](./docs/SYSTEM_DESIGN.md), and [docs/ARCHITECTURE_DECISIONS.md](./docs/ARCHITECTURE_DECISIONS.md). Verified `0` broken Markdown links across the repository.
2. **Repository Hygiene**:
   - Added `*.tsbuildinfo` to [.gitignore](file:///Users/panda11/Desktop/vyaparsetu/.gitignore), removed tracked `apps/web/tsconfig.tsbuildinfo`, and removed empty `apps/web/cache/`.
   - Ran `pnpm format` across the workspace so Prettier checks pass cleanly.
3. **CI/CD Hardening ([.github/workflows/ci.yml](file:///Users/panda11/Desktop/vyaparsetu/.github/workflows/ci.yml))**:
   - Moved `pnpm/action-setup@v4` before `actions/setup-node@v4` (`cache: 'pnpm'`).
   - Added `postgis/postgis:16-3.4-alpine` and `redis:7.4-alpine` service containers with healthchecks.
   - Added `prisma validate`, `pnpm db:migrate:deploy`, `prisma migrate status`, `pnpm format:check`, and Playwright Chromium E2E (`pnpm test:e2e`) steps.
4. **Docker Build Fixes**:
   - Added [.dockerignore](file:///Users/panda11/Desktop/vyaparsetu/.dockerignore).
   - Updated [api.Dockerfile](file:///Users/panda11/Desktop/vyaparsetu/infrastructure/docker/api.Dockerfile), [worker.Dockerfile](file:///Users/panda11/Desktop/vyaparsetu/infrastructure/docker/worker.Dockerfile), and [web.Dockerfile](file:///Users/panda11/Desktop/vyaparsetu/infrastructure/docker/web.Dockerfile) to copy all workspace `package.json` manifests before `pnpm install --frozen-lockfile` and fixed `web.Dockerfile`'s production runner (`WORKDIR /app/apps/web`, copying `next.config.ts`, running `./node_modules/.bin/next start --port 3000`).
5. **Playwright E2E Setup**:
   - Installed Playwright Chromium binary (`chromium_headless_shell-1255`) locally and verified `apps/web/e2e/home.spec.ts`.

---

## 2. Commands Executed & Actual Pass/Fail Results (Post CI-Fix Verification)

| Command                                                                          | Outcome            | Observed Result                                                                                                                                                                              |
| -------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm format && pnpm format:check`                                               | **PASSED**         | All matched workspace files use Prettier code style (`exit 0`).                                                                                                                              |
| `CI=1 pnpm lint`                                                                 | **PASSED**         | `14/14` Turborepo tasks passed across all 8 workspace packages/apps (`0` ESLint errors).                                                                                                     |
| `CI=1 pnpm typecheck`                                                            | **PASSED**         | All 8 packages/apps passed strict `tsc --noEmit` after `db:generate`.                                                                                                                        |
| `CI=1 pnpm test --force`                                                         | **PASSED**         | Uncached unit tests passed: `8` suites, `16` tests (`config` 2, `database` 2 mocked `$queryRaw`, `logger` 1, `shared-types` 1, `validation` 3, `api` 4, `worker` 2, `web` 1 mocked `fetch`). |
| `CI=1 pnpm test:integration`                                                     | **PASSED**         | `apps/api` (`test/integration/app.e2e-spec.ts`): `1` suite, `4` tests passed (`supertest` HTTP integration with mocked `DatabaseService`, `RedisService`, `QueueService`).                   |
| `CI=1 pnpm build`                                                                | **PASSED**         | `9/9` Turborepo tasks succeeded (`packages/*`, `api`, `worker`, and `web` Next.js 16.5.1 production build).                                                                                  |
| `pnpm test:e2e`                                                                  | **PASSED**         | Next.js production server started on `:3000`; `1/1` Playwright E2E test passed (`887ms`).                                                                                                    |
| `node scripts/check-env.mjs`                                                     | **PASSED**         | All root and app `.env.example` templates verified present.                                                                                                                                  |
| `DATABASE_URL=... pnpm --filter @vyaparsetu/database exec prisma validate`       | **PASSED**         | `packages/database/prisma/schema.prisma` valid.                                                                                                                                              |
| Markdown link check across all `.md` files                                       | **PASSED**         | `0` broken relative links across all docs.                                                                                                                                                   |
| `docker compose -f infrastructure/docker/docker-compose.yml config`              | **FAILED** (`127`) | `zsh: command not found: docker` — Docker / Docker Compose is not installed on this host.                                                                                                    |
| `DATABASE_URL=... pnpm --filter @vyaparsetu/database exec prisma migrate deploy` | **FAILED** (`1`)   | `Error: P1001: Can't reach database server at localhost:5432` — no local PostgreSQL server running on this host.                                                                             |

### CI Run `49840840030` Diagnosis & Fix

- **Observed Failure**: GitHub Actions run `49840840030` (commit `6eb74ac`) failed in step `Unit & integration tests` (`packages/database` `pnpm run test exited (1)`). Raw job logs returned `403 Must have admin rights to Repository` via unauthenticated GitHub REST API and Chrome DevTools MCP was unavailable (`DevToolsActivePort` missing).
- **Root Cause Identified & Reproduced**: In [turbo.json](./turbo.json), `build`, `lint`, `typecheck`, `test`, `test:unit`, and `test:integration` only declared `^db:generate` (upstream dependency) instead of `db:generate` (same-package dependency), while [packages/database/package.json](./packages/database/package.json) also re-ran `prisma generate` inside `build` and `typecheck`. As a result, `turbo run test` executed `@vyaparsetu/database#db:generate` concurrently with `@vyaparsetu/database#test`, and `prisma generate` was empirically verified to delete `.prisma/client/index.js` mid-run (`sawMissingOrTruncated: true`), racing Jest's `@prisma/client` import.
- **Fix Applied**:
  - Updated [turbo.json](./turbo.json) so `build`, `lint`, `typecheck`, `test`, `test:unit`, and `test:integration` depend on `["^build", "^db:generate", "db:generate"]`, guaranteeing `db:generate` finishes before `packages/database` Jest/build/typecheck/lint run.
  - Removed duplicate `prisma generate &&` from `build` and `typecheck` in [packages/database/package.json](./packages/database/package.json).
  - Clarified `describe` titles in [packages/database/test/database.spec.ts](./packages/database/test/database.spec.ts) and [apps/api/test/integration/app.e2e-spec.ts](./apps/api/test/integration/app.e2e-spec.ts) so mocked tests never falsely claim real PostgreSQL integration.

---

## 3. Remaining Blockers

1. **No Docker / PostgreSQL / Redis Runtime on Local Host**:
   - `docker`, `psql`, and `redis-server` are not installed on this machine, so `docker compose config`, `docker build`, live `prisma migrate deploy` against PostgreSQL+PostGIS, and live `/api/v1/health/ready` / worker roundtrips could not be executed locally.
   - CI ([.github/workflows/ci.yml](file:///Users/panda11/Desktop/vyaparsetu/.github/workflows/ci.yml)) is now configured with `postgis/postgis:16-3.4-alpine` and `redis:7.4-alpine` service containers to validate migrations on push/PR.

---

## 4. Git Baseline Status

- **Branch**: `main`
- **Baseline Commit Hash**: `5f326176285e1c7771c11dabc385df4014fa91c1` (`5f32617`) — `chore(foundation): complete M0 architecture docs and M1 repository foundation` (`136` files).
- **Status Report Commit**: Followed immediately by updating and committing `PROJECT_STATUS.md` so the working tree remains clean without rewriting history.

---

## 5. M1 Definition of Done Checklist

- [x] Monorepo workspace (`pnpm` + Turborepo) configured with strict TypeScript & ESLint
- [x] Authoritative M0 architecture & design docs consolidated under `docs/` with zero broken links
- [x] Core shared packages implemented & tested (`config`, `database`, `logger`, `shared-types`, `validation`)
- [x] NestJS API (`apps/api`), BullMQ Worker (`apps/worker`), and Next.js Web (`apps/web`) implemented & building cleanly
- [x] Prettier formatting (`pnpm format:check`), `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, and `pnpm build` passing
- [x] Playwright Chromium installed and `pnpm test:e2e` passing (`1/1`)
- [x] GitHub Actions CI updated with proper `pnpm` setup, `format:check`, Postgres+PostGIS & Redis services, `prisma migrate deploy`, and Playwright E2E
- [x] Dockerfiles updated for monorepo `--frozen-lockfile` and runner stages
- [x] Baseline git commit created (`5f326176285e1c7771c11dabc385df4014fa91c1`)
- [ ] **Host-local Docker & Live DB Verification** _(blocked locally by missing Docker/PostgreSQL on this machine; automated in CI)_: run `docker compose -f infrastructure/docker/docker-compose.yml up -d`, `pnpm db:migrate:deploy`, and verify live `GET /api/v1/health/ready` (`200`).

---

## 6. Exact Next Engineering Task (Awaiting Your Approval)

1. _(Optional on host if Docker Desktop / OrbStack is installed, or via GitHub Actions CI)_: Verify live `docker compose up -d`, `pnpm db:migrate:deploy`, and `/api/v1/health/ready` against real PostGIS + Redis.
2. Upon your approval, begin **M2 / Release 1 — Merchant Foundation**:
   - Confirm open product questions (`Q-01`–`Q-09` / `Q-DB-01`–`Q-DB-10` in [docs/DATABASE_DESIGN.md](./docs/DATABASE_DESIGN.md)).
   - Implement Release 1 Prisma schema & SQL migration (`users`, `otp_challenges`, `user_sessions`, `refresh_tokens`, `businesses`, `stores`, `merchant_memberships`, composite FKs, RLS policies).
   - Implement `AuthModule`, `BusinessesModule`, `StoresModule`, `MembershipsModule`, `MerchantTenantGuard`, `AuditService`, and cross-tenant isolation integration tests.
