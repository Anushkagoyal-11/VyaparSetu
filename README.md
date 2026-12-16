# VyaparSetu

**VyaparSetu** is a neighbourhood commerce operating system for India connecting merchants, customers, families, digital Khata ledgers, local storefronts, and shared delivery operations.

## Workspace Structure (Release 0 — Engineering Foundation)

- `apps/web` — Next.js 16 App Router + React 19 + Tailwind CSS v4 frontend & PWA shell
- `apps/api` — NestJS 11 modular monolith REST API (`/api/v1`)
- `apps/worker` — BullMQ asynchronous worker process
- `packages/config` — Zod-validated environment configuration loaders
- `packages/database` — Prisma ORM schema, initial PostgreSQL/PostGIS foundation migration, health & transaction helpers
- `packages/logger` — Structured Pino logger with sensitive-field redaction and `AsyncLocalStorage` correlation IDs
- `packages/shared-types` — Canonical API envelopes, error codes, health contracts, and role/permission enums
- `packages/validation` — Shared Zod validators (Indian mobile numbers, PIN codes, pagination, paise, idempotency keys)
- `docs/` — [System Design](./docs/SYSTEM_DESIGN.md), [Architecture Decisions](./docs/ARCHITECTURE_DECISIONS.md), [PRD](./docs/PRD.md), [Database Design](./docs/DATABASE_DESIGN.md), [ER Diagram](./docs/ER_DIAGRAM.md), [Financial Rules](./docs/FINANCIAL_RULES.md), [Database Design Review Report](./docs/DATABASE_DESIGN_REVIEW_REPORT.md), [Intelligence Architecture](./docs/INTELLIGENCE_ARCHITECTURE.md), [API Specification](./docs/API_SPECIFICATION.md), [Security](./docs/SECURITY.md), [Delivery Design](./docs/DELIVERY_DESIGN.md), [Implementation Roadmap](./docs/IMPLEMENTATION_ROADMAP.md), [Testing Strategy](./docs/TESTING_STRATEGY.md), [Risk Register](./docs/RISK_REGISTER.md), [Runbook](./docs/RUNBOOK.md), and [ADRs](./docs/ADR/)
- `infrastructure/` — Docker Compose (`PostGIS`, `Redis`, `MinIO`), Dockerfiles, and monitoring baseline

## Quick Start

See [docs/RUNBOOK.md](./docs/RUNBOOK.md) for local setup, database migrations, health probes, and test commands.
