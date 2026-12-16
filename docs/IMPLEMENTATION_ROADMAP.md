# VyaparSetu — Implementation Roadmap

> **Delivery Philosophy**: Build incrementally in independently testable vertical slices sized for one developer. Never advance to the next release until Definition of Done checks pass on the current release.

---

## Milestone 0 — Engineering Foundation _(Completed in Workspace)_

- Monorepo (`pnpm` + Turborepo), strict TypeScript, ESLint, Prettier.
- Shared packages: `config`, `logger`, `shared-types`, `validation`, `database` (foundation tables `audit_logs`, `idempotency_records`, `outbox_events`).
- `apps/api` (`/api/v1/health/live`, `/ready`), `apps/worker` (`system-maintenance`), `apps/web` (`/`, `/api/health`).
- Docker Compose (`PostGIS`, `Redis`, `MinIO`) and GitHub Actions CI.

---

## Release 1 / M2 — Merchant Foundation (Current Milestone)

**Goal**: Phone-first OTP identity, cookie/CSRF sessions, businesses/stores, capability authorization, and Phase 3 RLS tenant isolation.

- **M2 Phase 1 (Identity Foundation)**: `users`, `otp_challenges` (persisted delivery status + outbox retries), `user_sessions`, `refresh_tokens` migration; `libphonenumber-js` E.164 normalization; `AuthModule` (`/auth/csrf`, `/otp/request`, `/otp/verify`, `/refresh`, `/logout`, `/me`) with `HttpOnly` cookies, CSRF guard, Redis rate limiting, unit & real PostgreSQL integration tests.
- **M2 Phase 2 (Business & Store Foundation)**: `businesses`, `stores` (optional PostGIS `geography(Point, 4326)`), `merchant_memberships` migration; atomic Business + `OWNER` membership creation, store CRUD, real PostgreSQL integration tests.
- **M2 Phase 3 (Authorization & RLS)**: Capability-based `MerchantTenantGuard`, role-default vs explicit permission grants, `vyapar_app` (`NOBYPASSRLS`) + `FORCE ROW LEVEL SECURITY` + transaction-local `set_config` wrapper, cross-tenant security tests.
- **M2 Phase 4 (Frontend Onboarding)**: Next.js login/OTP, single-flight + `navigator.locks`/`BroadcastChannel` multi-tab refresh coordination (`401` retry queue, no recursive loops, cross-tab `AUTH_SESSION_ENDED` logout on refresh failure/reuse compromise per [SECURITY.md](./SECURITY.md)), business onboarding, store creation, protected dashboard, business/store switcher, logout, Playwright E2E tests. _(Explicit dependency required before browser multi-tab usage.)_
- **M2 Phase 5 (Final Hardening)**: Full verification suite, security audit, and documentation sync.

---

## Release 2 — Catalogue & Inventory

**Goal**: Manage store products/variants and guarantee every stock change is traceable.

- **T2.1**: Prisma migration for `categories`, `products`, `product_variants`, `inventory_balances`, `stock_movements`, `suppliers`.
- **T2.2**: `CatalogueModule` (categories, products, variants, SKU/barcode uniqueness per business).
- **T2.3**: `InventoryModule` — atomic stock adjustments (`OPENING_STOCK`, `PURCHASE_IN`, `MANUAL_ADJUSTMENT`, `DAMAGE_WRITE_OFF`) appending `stock_movements`.
- **T2.4**: `SuppliersModule` foundation (supplier directory).
- **T2.5**: Merchant catalogue & stock ledger UI in `apps/web`.

---

## Release 3 — POS & Billing

**Goal**: Fast, idempotent in-store billing with atomic stock deduction and invoices.

- **T3.1**: Prisma migration for `sales`, `sale_items`.
- **T3.2**: `PosModule` + `SalesModule` — idempotent checkout (`Idempotency-Key`), integer-paise calculation, atomic stock deduction, sequential per-store invoice numbers.
- **T3.3**: Daily sales summary endpoint (`GET /merchants/:id/sales/summary`).
- **T3.4**: POS web interface in `apps/web` + printable receipt view + Playwright POS checkout test.

---

## Release 4 — Customers, Families & Digital Khata _(MVP Stage 1 Pilot Milestone)_

**Goal**: Launch merchant-isolated, append-only Family Khata ledgers and monthly statements.

- **T4.1**: Prisma migration for `customers`, `families`, `family_members`, `khata_accounts`, `khata_transactions`, `khata_statements`.
- **T4.2**: Extract `@vyaparsetu/financial-engine` package for pure integer-paise ledger & statement arithmetic (unit-tested exhaustively).
- **T4.3**: `FamiliesModule` with `FamilyMemberGuard` (`HEAD`, `DESIGNATED_PAYER`, `ADULT_MEMBER`, `DEPENDENT_MEMBER`).
- **T4.4**: `KhataModule` — row-locked append-only `DEBIT`/`CREDIT`/`REVERSAL`/`ADJUSTMENT` entries, POS-to-Khata credit integration, reversal audit logs.
- **T4.5**: Worker job in `apps/worker` to generate monthly `khata_statements` + customer/family Khata UI.

---

## Release 5 — Storefront & Single-Store Ordering _(MVP Stage 2 Online Launch)_

- **T5.1**: Public storefront endpoints (`/api/v1/storefront/:slug`) + QR code generation.
- **T5.2**: Prisma migration for `carts`, `parent_orders`, `merchant_orders` (1:1 initially).
- **T5.3**: Single-store checkout with explicit order state machine + merchant order management queue.
- **T5.4**: Public storefront `/s/[slug]` and customer checkout UI in `apps/web`.

---

## Release 6 — Payments, Webhooks & Notifications

- **T6.1**: `PaymentGateway` interface + provider adapter (raw-body HMAC webhook verification).
- **T6.2**: Idempotent payment settlement for online orders and online Khata repayments.
- **T6.3**: Refund state machine + worker notification dispatch (`outbox_events` -> BullMQ -> SMS/WhatsApp) + nightly reconciliation job.

---

## Release 7 — Location & Delivery

- **T7.1**: Extract `@vyaparsetu/location-engine`; PostGIS store coordinates, customer addresses, service area polygons.
- **T7.2**: Delivery partners, `delivery_tasks`, rider assignment, tracking state machine & WebSocket updates (only where live tracking requires it).

---

## Release 8 — Multi-Store Commerce

- **T8.1**: Multi-store cart & checkout creating 1 `ParentOrder` -> N `MerchantOrder`s with independent store acceptance/cancellation.
- **T8.2**: Multi-store delivery feasibility check and optional shared delivery batching rules.

---

## Release 9 — VyaparSetu Intelligence _(See [INTELLIGENCE_ARCHITECTURE.md](./INTELLIGENCE_ARCHITECTURE.md))_

### Phase 9A — Intelligence MVP (Deterministic TypeScript + BullMQ)

- **T9.1**: Prisma migration for `external_signal_snapshots` (curated festival calendar), `demand_forecasts`, `inventory_recommendations`, `alert_rules`, `alert_events`.
- **T9.2**: Create `@vyaparsetu/intelligence-engine` pure-TypeScript package (censored-demand stockout correction, 7d/30d statistical forecasts, Safety Stock, Reorder Point, Days-of-Cover risk scoring).
- **T9.3**: `IntelligenceModule` (API) + nightly `apps/worker` forecast/alert batch jobs + approval endpoint delegating to deterministic `SuppliersService` / `InventoryService` (never autonomous mutations).
- **T9.4**: Merchant Inventory Risk, Reorder Suggestions & Custom Alerts UI in `apps/web`.

### Phase 9B — Contextual Signals & AI Merchant Copilot

- **T9.5**: Geo-clustered weather ingestion job (cached per pincode/grid) + festival uplift factors.
- **T9.6**: Prisma migration for `copilot_sessions`, `copilot_messages`; multilingual Voice & AI Merchant Copilot with PII-stripped read-only tools, Redis token quotas, and confirm-gated draft proposals.

### Phase 9C — Advanced Future Intelligence _(Deferred Until Density & Backtest Justify)_

- **T9.7**: `intelligence_scenarios` table + deterministic What-If Business Scenario Simulator (`PRICE_CHANGE`, `PROMO_DISCOUNT`, `REORDER_BUDGET`).
- **T9.8**: Wholesale commodity price intelligence (public mandi feeds + `k`-anonymized regional benchmarks) and optional Python batch ML sidecar (`services/ml-engine/`) if offline backtests prove `>= 15%` WAPE improvement.

---

## Release 10 — Operations, Hardening & Expansion

- **T10.1**: Platform Admin & Support dispute workflows, security penetration hardening, load testing, neighbourhood expansion tooling.
