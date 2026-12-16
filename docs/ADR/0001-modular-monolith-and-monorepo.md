# ADR 0001: Modular Monolith + BullMQ Workers in a pnpm/Turborepo Monorepo

- **Status**: Accepted
- **Date**: 2026-12-10

## Context

VyaparSetu combines merchant POS, inventory, digital Khata ledgers, storefront ordering, and local delivery. Splitting into microservices prematurely would introduce distributed transactions across inventory, billing, and Khata ledgers, slowing delivery and weakening ACID guarantees.

## Decision

1. Run `apps/api` as a domain-modular NestJS monolith backed by PostgreSQL transactions.
2. Offload slow, retryable, and scheduled workloads (notifications, outbox relay, statements, reconciliation) to `apps/worker` via Redis + BullMQ.
3. Organize shared contracts (`shared-types`, `validation`, `config`, `logger`, `database`) in a `pnpm` + Turborepo monorepo.
4. Defer creating future packages (`ui`, `financial-engine`, `location-engine`) until their respective releases (`1`, `4`, `7`) need real code.

## Consequences

- Strong ACID consistency across billing, inventory, and Khata writes.
- Simple local Docker Compose workflow and deterministic CI.
- Clear domain module boundaries allow selective extraction later only if measured bottlenecks justify it.
