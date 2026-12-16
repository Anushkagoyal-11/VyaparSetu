# VyaparSetu — Operations Runbook

## 1. Local Development Setup

### Prerequisites

- Node.js `24.x` (see `.nvmrc`)
- `pnpm` (`12.x` via `corepack enable`)
- Docker & Docker Compose (for local PostgreSQL+PostGIS, Redis, MinIO)

### Steps

1. Copy environment templates:
   ```bash
   cp .env.example .env
   cp apps/api/.env.example apps/api/.env
   cp apps/worker/.env.example apps/worker/.env
   cp apps/web/.env.example apps/web/.env
   ```
2. Start local backing services:
   ```bash
   docker compose -f infrastructure/docker/docker-compose.yml up -d
   ```
3. Install dependencies and generate Prisma client:
   ```bash
   pnpm install
   pnpm db:generate
   pnpm db:migrate:deploy
   ```
4. Start all apps in dev mode:
   ```bash
   pnpm dev
   ```

## 2. Verification Commands

- `pnpm lint` — ESLint across all apps & packages
- `pnpm typecheck` — Strict TypeScript check across workspace
- `pnpm test` — Unit tests across workspace
- `pnpm test:integration` — NestJS API integration tests (`supertest`)
- `pnpm build` — Full workspace production build
- `pnpm test:e2e` — Playwright E2E tests (`apps/web`)

## 3. Health Checks & Triage

- **API Liveness**: `curl http://localhost:4000/api/v1/health/live`
- **API Readiness**: `curl http://localhost:4000/api/v1/health/ready`
  - If `503 DEPENDENCY_UNAVAILABLE`, inspect `error.details` (`database`, `redis`, `queue`) and verify Docker container health (`docker compose ps`).
- **Worker Health**: `curl http://localhost:4002/health/ready`
- **Web Health**: `curl http://localhost:3000/api/health`

## 4. Database Migrations & Backups

- Create migration in dev: `pnpm --filter @vyaparsetu/database prisma migrate dev --name <change>`
- Apply in CI/production: `pnpm db:migrate:deploy`
- Always take a logical/snapshot backup (`pg_dump --format=custom`) before applying destructive or financial-table migrations.
