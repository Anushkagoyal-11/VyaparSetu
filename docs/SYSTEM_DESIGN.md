# VyaparSetu — System Design

> **Architecture Style**: Domain-Modular Monolith + Asynchronous Background Workers  
> **Primary Stack**: Next.js 16 (React 19, TypeScript, Tailwind CSS v4) · NestJS 11 (Node.js, TypeScript) · PostgreSQL 16 + PostGIS (`pgcrypto`, `pg_trgm`, Prisma 6) · Redis 7 + BullMQ · S3-compatible Object Storage  
> **Related Docs**: [ARCHITECTURE_DECISIONS.md](./ARCHITECTURE_DECISIONS.md) · [ER_DIAGRAM.md](./ER_DIAGRAM.md) · [FINANCIAL_RULES.md](./FINANCIAL_RULES.md) · [Database Design](./DATABASE_DESIGN.md) · [Security](./SECURITY.md) · [Intelligence Architecture](./INTELLIGENCE_ARCHITECTURE.md)

---

## 1. System Context Diagram

```mermaid
flowchart TB
  Merchant["Merchant Staff<br/>(Owner / Manager / Cashier / Clerk)"]
  Family["Customers & Families<br/>(Head / Designated Payer / Members)"]
  Rider["Delivery Partners<br/>(Neighbourhood Riders)"]
  Admin["Platform Operations & Support"]

  VyaparSetu["VyaparSetu Platform<br/>(Web + API + Worker)"]

  SMS["OTP / SMS / WhatsApp Gateway"]
  PGW["Payment Gateway<br/>(UPI / Cards / Netbanking)"]
  S3["Object Storage<br/>(Images / Invoices / Statements)"]
  AI["Voice & LLM Provider<br/>(Read-Only / Draft-Only)"]

  Merchant -->|"POS, Inventory, Khata, Orders"| VyaparSetu
  Family -->|"Storefront, Orders, Family Khata"| VyaparSetu
  Rider -->|"Pickup, Drop, Live Status"| VyaparSetu
  Admin -->|"Ops, Disputes, Audits"| VyaparSetu

  VyaparSetu -->|"OTP & Receipt Alerts"| SMS
  VyaparSetu <-->|"Payment Intents & Signed Webhooks"| PGW
  VyaparSetu <-->|"Signed Media & PDF Storage"| S3
  VyaparSetu <-->|"Transcription & Advisory Insights"| AI
```

---

## 2. Container Architecture Diagram

```mermaid
flowchart LR
  subgraph Client["Client & Edge"]
    Browser["Browser / Mobile PWA<br/>(Merchant POS, Storefront, Family Portal)"]
  end

  subgraph AppTier["Stateless Application Tier"]
    Web["apps/web<br/>Next.js 16 (App Router + SSR/API Proxy)"]
    API["apps/api<br/>NestJS 11 Modular Monolith (/api/v1)"]
    Worker["apps/worker<br/>BullMQ Worker + Health Server (:4002)"]
  end

  subgraph DataTier["Stateful Data & Messaging Tier"]
    Postgres[("PostgreSQL 16 + PostGIS + RLS<br/>Primary Source of Truth (vyapar_app)")]
    Redis[("Redis 7<br/>Cache, Rate Limits, Locks, BullMQ")]
    MinIO[("Object Storage (MinIO / S3)<br/>Product Media, Invoices, Statements")]
  end

  Browser -->|"HTTPS"| Web
  Browser -->|"HTTPS REST /api/v1 (+ WS later)"| API
  Web -->|"Internal REST / SSR"| API
  API -->|"Prisma ORM (ACID TX + Local RLS GUCs)"| Postgres
  API -->|"ioredis"| Redis
  API -->|"BullMQ Enqueue"| Redis
  API -->|"Presigned URLs / Put"| MinIO
  Worker -->|"BullMQ Consume"| Redis
  Worker -->|"Prisma ORM (SYSTEM_WORKER GUC)"| Postgres
  Worker -->|"Upload PDFs / Receipts"| MinIO
```

---

## 3. Backend Module Boundaries (`apps/api`)

Controllers handle HTTP parsing/auth decorators only and delegate strictly to domain services. Cross-module communication uses explicit service interfaces or transactional outbox events — never direct table writes into another module's private tables.

| Domain Module Group                                                         | Owned Entities / Responsibilities                                                                                                                                                                                                                        | Public Interface Boundary                                                                       | Release       |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------- |
| **Platform Core** (`core`, `database`, `redis`, `queue`, `health`, `audit`) | Config loading, Prisma lifecycle, transaction-local RLS GUC setup (`set_config(..., true)`), Redis/BullMQ connections, `/health/live`, `/health/ready`, immutable `audit_logs`, `idempotency_records`, `outbox_events`                                   | `DatabaseService`, `RedisService`, `QueueService`, `AuditService`                               | R0 / R1       |
| **Identity & Access** (`auth`, `users`, `sessions`)                         | Atomic `otp_challenges` (`FOR UPDATE` + persisted `delivery_status` & outbox retries), `user_sessions`, single-use `refresh_tokens` rotation + reuse detection, dual `HttpOnly` cookies + CSRF, phone-first `users` (optional email, no `password_hash`) | `AuthService`, `JwtAuthGuard`, `CsrfGuard`, `UsersService`                                      | R1 (M2 Ph1)   |
| **Merchant & Tenancy** (`businesses`, `stores`, `memberships`)              | Business/store profiles (optional `stores.location` PostGIS `geography(Point, 4326)`), operating hours, staff memberships (`UNIQUE NULLS NOT DISTINCT`, role defaults vs explicit `permissions`), tenant RBAC + Phase 3 RLS                              | `MerchantTenantGuard`, `BusinessesService`, `StoresService`                                     | R1 (M2 Ph2–3) |
| **Catalogue & Stock** (`catalogue`, `inventory`, `suppliers`)               | Categories, products, variants (`NUMERIC(14,3)` UOM), `inventory_balances` (`quantity_on_hand`, `quantity_reserved`, `allow_negative_stock`), append-only `stock_movements`, `stock_reservations` (R5), suppliers/POs                                    | `CatalogueService`, `InventoryService` (atomic stock debit/reserve/credit)                      | R2 / R5       |
| **POS & Sales** (`pos`, `sales`)                                            | In-store cart/billing (`sales`, `sale_items`), invoices, daily sales summaries                                                                                                                                                                           | `PosSalesService` (calls `InventoryService` + `KhataService` in canonical lock order inside TX) | R3            |
| **CRM, Families & Khata** (`customers`, `families`, `khata`, `statements`)  | Customers (`family_id` bridge), family permissions, merchant-isolated `khata_accounts` (`last_sequence_no`), append-only `khata_transactions` (`signed_amount_paise`, `sequence_no`), `khata_statements`                                                 | `FamiliesService`, `KhataService` (row-locked append-only ledger)                               | R4            |
| **Storefront & Orders** (`storefront`, `discovery`, `cart`, `orders`)       | Public store views, `pg_trgm` + PostGIS discovery, `carts` / `cart_items`, `parent_orders`, `merchant_orders`, `merchant_order_items`                                                                                                                    | `DiscoveryService`, `OrdersService`                                                             | R5 / R8       |
| **Payments & Alerts** (`payments`, `refunds`, `notifications`)              | `payments`, `payment_attempts`, `payment_allocations`, `payment_webhook_events`, `refunds`, raw-body HMAC verification, reconciliation, notification dispatch                                                                                            | `PaymentsService`, `NotificationsService`                                                       | R6            |
| **Location & Delivery** (`locations`, `delivery`, `tracking`)               | PostGIS `store_locations` & `service_areas`, `customer_addresses`, `delivery_partners`, `delivery_tasks`, rider assignment, WS tracking                                                                                                                  | `LocationsService`, `DeliveryService`                                                           | R7 / R8       |
| **Intelligence** (`intelligence`, `copilot`, `voice`)                       | 7d/30d demand forecasts, ROP/safety stock, stockout risk, alert rules/events, what-if simulator, read-only multilingual copilot & draft action proposals (`intelligence_*` tables, RLS-scoped)                                                           | `IntelligenceService`, `CopilotService` (read-only + user-confirmed target calls)               | R9A–R9C       |
| **Operations** (`admin`, `support`)                                         | Platform administration, disputes, settlement overrides (audited)                                                                                                                                                                                        | `AdminService`, `SupportService`                                                                | R10           |

---

## 4. Frontend Architecture (`apps/web`)

- **Framework**: Next.js 16 App Router (`React 19`, `TypeScript`, `Tailwind CSS v4`).
- **Route Surface Partitioning**:
  - `/` & `/s/[slug]`: Public storefront & SEO-friendly SSR catalogue pages.
  - `/merchant/*`: Authenticated Merchant OS (Dashboard, Catalogue, Inventory, POS Billing, Store Orders, Khata).
  - `/family/*`: Authenticated Customer & Family Portal (Orders, Family Members, per-Merchant Khata & Statements).
  - `/rider/*` (R7+): Mobile-responsive delivery partner task views.
- **PWA Readiness**: Web manifest and responsive mobile-first layouts so neighbourhood merchants on tablets/phones and riders on Android devices can operate seamlessly; offline POS queue caching may be evaluated later only with explicit conflict/idempotency rules.
- **Shared Packages**: Consumes `@vyaparsetu/shared-types`, `@vyaparsetu/validation`, `@vyaparsetu/config`, and (from Release 1+) `@vyaparsetu/ui`.

---

## 5. Background Worker Responsibilities (`apps/worker`)

`apps/worker` is a stateless Node.js process consuming BullMQ queues backed by Redis, with a lightweight HTTP health server (`:4002/health/live`, `:4002/health/ready`):

- **Outbox Relay (`outbox-relay`)**: Polls/claims `PENDING` rows from `outbox_events` and dispatches typed jobs with deterministic `jobId`s.
- **Notifications & OTP Outbox (`notifications`)**: Sends OTP/order/Khata SMS, WhatsApp, or push alerts with provider retry handling; OTP retries verify challenge expiry/invalidation before dispatch and wipe encrypted OTP payloads upon completion/expiry.
- **Financial & Reporting (`statements-reconciliation`)**: Generates monthly Khata PDF/JSON statements (`khata_statements`) and runs nightly payment/ledger reconciliation checks.
- **Inventory & Maintenance (`system-maintenance`)**: Releases expired `stock_reservations` (`WORKER` actor type on `stock_movements`), cleans up stale `idempotency_records`, processes image thumbnails, and emits worker heartbeats.
- **VyaparSetu Intelligence (`intelligence-batch` — Release 9)**: Runs nightly censored-demand-adjusted forecasting (7d/30d), ROP/safety stock & stockout risk scoring, geo-clustered weather/festival ingestion, and alert rule evaluation (dispatching notifications via `outbox_events`).
- Every worker job **must be idempotent** (safe to retry on crash/network timeout) and carry `correlationId` for end-to-end log tracing.

---

## 6. External Integrations (Behind Adapter Interfaces)

1. **SMS / WhatsApp / OTP Provider**: Abstracted behind `MessagingGateway` (`ConsoleMessagingAdapter` in dev/test; DLT-compliant Indian SMS/WhatsApp provider in production).
2. **Payment Gateway (Release 6)**: Abstracted behind `PaymentGateway` with raw-body HMAC webhook signature verification, `payment_webhook_events` deduplication, and status polling fallback for reconciliation.
3. **Object Storage (S3 / MinIO)**: Stores product images, KYC documents, invoice PDFs, and monthly Khata statements; private documents use short-lived presigned URLs (never public buckets).
4. **Intelligence, Voice & External Signals (Release 9 — [INTELLIGENCE_ARCHITECTURE.md](./INTELLIGENCE_ARCHITECTURE.md))**:
   - Curated Indian festival calendar (internal DB) + daily geo-clustered weather feed (cached per pincode/grid cluster).
   - Cost-capped LLM & Speech-to-Text provider adapters receiving PII-stripped, tenant-scoped read-only summaries; outputs remain strictly advisory/drafts until a human confirms via RBAC endpoints.
   - Optional Python batch ML sidecar (`services/ml-engine/`, deferred to R9C) justified only once `>= 50` merchants with `>= 90–180` days of SKU history demonstrate measurable offline backtest gains over TypeScript statistical models.

---

## 7. Scaling Strategy (Measured, Incremental)

| Stage                             | Footprint        | Architecture Adjustments                                                                                                                                                                |
| --------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stage 1: Single Neighbourhood** | 1–20 stores      | Single `web`, `api`, `worker` instance + managed PostgreSQL (PostGIS) + Redis + S3.                                                                                                     |
| **Stage 2: One City**             | 20–500 stores    | Horizontally scale stateless `api`/`worker`/`web` instances; add PgBouncer (transaction pooling compatible with `is_local = true` RLS GUCs); CDN for public storefront images.          |
| **Stage 3: Multi-City**           | 500–5,000 stores | PostgreSQL read replicas for storefront discovery & merchant analytics; split BullMQ worker pools by queue SLA (`otp` vs `statements`).                                                 |
| **Stage 4: Large-Scale**          | 5,000+ stores    | Partition high-append tables (`audit_logs`, `stock_movements`, `khata_transactions`) by time/merchant only when query plans justify; extract hot read paths only on proven bottlenecks. |

---

## 8. Failure Handling, Data Isolation & Resilience

- **Three-Layer Tenant Isolation**:
  1. `MerchantTenantGuard` & `FamilyMemberGuard` verify active memberships and permissions.
  2. Domain repositories filter all tenant queries explicitly by verified `businessId`.
  3. PostgreSQL enforces composite `MATCH SIMPLE` `(business_id, ...)` foreign keys (`ON DELETE RESTRICT`) plus `FORCE ROW LEVEL SECURITY` under the non-superuser `vyapar_app` (`NOBYPASSRLS`) role using transaction-local `set_config` GUCs.
- **Multi-Record Atomicity & Canonical Lock Ordering**: Inventory deduction + POS sale + Khata debit execute inside a single PostgreSQL ACID transaction (`runInTransaction`), acquiring row locks in strict canonical order (`idempotency_records` -> `inventory_balances` by `id` -> `khata_accounts` by `id` -> `payments` / `merchant_orders`) to prevent deadlocks.
- **Database-Enforced Immutability**: `audit_logs` and `khata_transactions` revoke `UPDATE`, `DELETE`, and `TRUNCATE` from `vyapar_app` and enforce `BEFORE UPDATE OR DELETE` immutability triggers (`khata_transactions` also enforces reversal-cap and sign triggers).
- **Auth & Session Hardening**: Single active `otp_challenges` per `(phone_e164, purpose)` locked via `FOR UPDATE`, and single-use `refresh_tokens` rotation that immediately marks `user_sessions.status = 'COMPROMISED'` and revokes all session tokens on reuse.
- **Outbox Pattern & Dead-Letter Handling**: Avoids dual-write inconsistency between PostgreSQL and Redis/BullMQ; BullMQ configures exponential backoff (`attempts: 3+`) and retains failed jobs (`removeOnFail`) for operator inspection and replay.
- **Health Probes & Graceful Shutdown**: `/api/v1/health/ready` checks PostgreSQL (`SELECT 1`), Redis (`PING`), and BullMQ connectivity, returning `503 DEPENDENCY_UNAVAILABLE` when degraded; `SIGINT`/`SIGTERM` handlers drain HTTP servers, BullMQ workers, Redis, and Prisma cleanly.
