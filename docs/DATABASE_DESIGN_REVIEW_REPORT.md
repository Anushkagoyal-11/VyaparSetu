# VyaparSetu — Database Design Review Report

> **Reviewer Role**: Senior PostgreSQL Database Architect & Financial Systems Engineer  
> **Scope Reviewed**: [DATABASE_DESIGN.md](file:///Users/panda11/Desktop/vyaparsetu/docs/DATABASE_DESIGN.md), [ER_DIAGRAM.md](file:///Users/panda11/Desktop/vyaparsetu/docs/ER_DIAGRAM.md), [FINANCIAL_RULES.md](file:///Users/panda11/Desktop/vyaparsetu/docs/FINANCIAL_RULES.md), `SYSTEM_DESIGN.md`, `ARCHITECTURE_DECISIONS.md`, [SECURITY.md](file:///Users/panda11/Desktop/vyaparsetu/docs/SECURITY.md), and Release 0 [schema.prisma](file:///Users/panda11/Desktop/vyaparsetu/packages/database/prisma/schema.prisma)  
> **Status**: Ready for user review prior to starting Milestone 1 (Release 1 — Merchant Foundation)

---

## 1. Executive Summary

The original VyaparSetu database design established strong foundational principles — domain-modular monolith boundaries, integer-paise monetary values, append-only `khata_transactions`, `ParentOrder`/`MerchantOrder` separation, and transactional outbox + idempotency in Release 0.

However, a deep PostgreSQL and financial-systems audit uncovered **eight critical architectural gaps** that would expose the platform to cross-tenant data mixing, duplicate memberships, ledger sign ambiguity, concurrent over-reversals, fractional quantity loss, stock overselling, payment/webhook/refund races, and refresh-token theft persistence.

All findings have been resolved in the revised [DATABASE_DESIGN.md](file:///Users/panda11/Desktop/vyaparsetu/docs/DATABASE_DESIGN.md), [ER_DIAGRAM.md](file:///Users/panda11/Desktop/vyaparsetu/docs/ER_DIAGRAM.md), and [FINANCIAL_RULES.md](file:///Users/panda11/Desktop/vyaparsetu/docs/FINANCIAL_RULES.md) while strictly preserving:

- The domain-modular NestJS monolith + BullMQ worker architecture.
- Release-by-release database migration discipline (zero premature Prisma schema generation; Release 0 schema preserved accurately).
- All confirmed Master Blueprint business rules.

---

## 2. Detailed Review Findings & Changes by Design Concern

### 2.1 Composite Foreign Keys & Tenant Ownership Consistency

- **Gap Found**: Child tables stored `business_id` alongside single-column foreign keys (`store_id -> stores.id`, `category_id -> categories.id`, `product_id -> products.id`, `variant_id -> product_variants.id`, `customer_id -> customers.id`, `sale_id -> sales.id`, `khata_account_id -> khata_accounts.id`, `reversal_of_id -> khata_transactions.id`). Nothing in PostgreSQL prevented a bug from associating `business_id = B1` with a `store_id`, `variant_id`, or `reversal_of_id` belonging to `B2`. Additionally, `stock_movements` omitted `variant_id` from its FK definition despite referencing it in its unique index.
- **Change Made**:
  - Added composite unique constraints `UNIQUE (business_id, id)` on merchant-scoped parent tables, `UNIQUE (business_id, store_id, id)` on store-scoped tables (`inventory_balances`, `sales`, `merchant_orders`), and `UNIQUE (business_id, khata_account_id, id)` on `khata_transactions`.
  - Replaced cross-table single-column FKs with **composite FKs** (e.g., `FOREIGN KEY (business_id, store_id) REFERENCES stores(business_id, id)`), leveraging PostgreSQL's default `MATCH SIMPLE` semantics so nullable columns (`merchant_memberships.store_id`, `categories.parent_id`, `products.category_id`, `sales.customer_id`, `khata_transactions.reversal_of_id`) allow `NULL` while rejecting any non-null cross-tenant reference.
  - Added `ON DELETE RESTRICT` uniformly across financial, inventory, order, and core entity relationships.
- **Prisma 6 Implementation Note**: Because Prisma `6.19.x` has limitations modeling mixed-nullability composite `@relation` fields, `MATCH SIMPLE` composite FKs with nullable columns must be declared explicitly in the PostgreSQL SQL migrations.

### 2.2 Nullable `store_id` Uniqueness in `merchant_memberships`

- **Gap Found**: The prior specification noted `UNIQUE (business_id, store_id, user_id) (coalesced for business-wide)`. Standard PostgreSQL unique indexes treat `NULL != NULL`, allowing duplicate `(business_id, NULL, user_id)` rows, while `COALESCE` expression indexes rely on sentinel UUIDs and complicate `ON CONFLICT`.
- **Change Made**:
  - Specified PostgreSQL 16 native **`UNIQUE NULLS NOT DISTINCT (business_id, store_id, user_id)`** paired with canonical-row status transitions (`INVITED -> ACTIVE -> SUSPENDED -> REVOKED -> ACTIVE`) audited in `audit_logs`.
  - Documented the alternative split partial unique indexes (`WHERE store_id IS NULL AND status <> 'REVOKED'` and `WHERE store_id IS NOT NULL AND status <> 'REVOKED'`) in case historical revoked rows must be retained separately.
  - Flagged simultaneous business-wide + store-scoped membership precedence as explicit product decision `Q-DB-05`.

### 2.3 Khata Reversal Rules, Partial Reversals, Concurrency & Balance Reconciliation

- **Gap Found**:
  1. `khata_transactions` lacked a sign/direction column (`amount_paise` alone cannot distinguish whether `REVERSAL` or `ADJUSTMENT` increases or decreases debt).
  2. No DB-level or concurrency guard prevented reversing another `REVERSAL`, reversing in the wrong sign, or over-reversing via two concurrent partial/full reversal requests.
  3. Ordering relied solely on `created_at`, which can collide under concurrent/fast transactions.
  4. Append-only enforcement relied solely on application code ("forbids update/delete").
- **Change Made**:
  - Added `amount_paise BIGINT CHECK (amount_paise > 0)` AND `signed_amount_paise BIGINT CHECK (signed_amount_paise <> 0 AND abs(signed_amount_paise) = amount_paise)` with `CHECK` constraints tying `DEBIT` (`+`) and `CREDIT` (`-`).
  - Added monotonic gapless `sequence_no BIGINT` (`UNIQUE (khata_account_id, sequence_no)`) backed by `khata_accounts.last_sequence_no` under `SELECT ... FOR UPDATE`.
  - Added composite reversal FK `(business_id, khata_account_id, reversal_of_id)` and specified a PostgreSQL `BEFORE INSERT` trigger verifying target `entry_type IN ('DEBIT', 'CREDIT')`, strictly opposite sign, and cumulative `SUM(reversals) <= target.amount_paise` (supporting partial reversals cleanly).
  - Added `REVOKE UPDATE, DELETE, TRUNCATE` + `BEFORE UPDATE OR DELETE` immutability triggers on `khata_transactions` and `audit_logs`.
  - Expanded `khata_statements` with `opening_balance_paise`, breakdown columns, `opening_sequence_no`, `closing_sequence_no`, and a reconciliation `CHECK` constraint, plus documented canonical lock ordering to prevent deadlocks.

### 2.4 Inventory Quantity Precision, Units of Measurement & Stock Reservation Semantics

- **Gap Found**: `inventory_balances.quantity_on_hand` and `stock_movements.quantity_delta`/`balance_after` were typed as `int`, breaking loose/weight/volume goods (`0.5 kg`, `0.25 L`) common in Indian kirana stores. Moreover, `stock_movements` listed `ORDER_RESERVE` and `ORDER_RELEASE`, yet `inventory_balances` had no `quantity_reserved` column and no reservation entity existed. Finally, `stock_movements` required non-null `actor_user_id` and had an over-broad unique index on `reference_id` that could collide on repeated manual adjustments.
- **Change Made**:
  - Changed inventory and line-item quantities to exact decimal **`NUMERIC(14, 3)`** in each variant's canonical `stock_unit`, adding `unit_of_measure`, `pack_size`, `allow_fractional_qty`, and `qty_step` on `product_variants` (plus `unit_snapshot` on `sale_items` and `merchant_order_items`).
  - Added `quantity_reserved NUMERIC(14, 3) >= 0` and `allow_negative_stock` to `inventory_balances`, and introduced **`stock_reservations`** (Release 5) to track per-order active/consumed/released/expired reservations cleanly.
  - Updated `stock_movements` to track both `on_hand_delta`/`on_hand_after` and `reserved_delta`/`reserved_after`, made `actor_user_id` nullable with `actor_type (USER|SYSTEM|WORKER)` for automated reservation-expiry workers, and scoped the replay unique index with `WHERE reference_type IS NOT NULL AND reference_id IS NOT NULL` plus optional `idempotency_key`.

### 2.5 Payment Attempts, Provider Webhook Idempotency, Refunds & Allocations

- **Gap Found**: The single `payments` table conflated logical payment intents with gateway retry attempts (`UNIQUE (provider, provider_payment_id)` directly on `payments`), lacked a raw webhook deduplication table, lacked `refunds`, and could not represent split-tender POS bills (Release 3) or multi-merchant payment splits / per-store partial refunds (Release 8).
- **Change Made**:
  - Refactored Release 6 into five cohesive tables:
    1. `payments` (canonical logical payment with mutually exclusive target `CHECK` constraint).
    2. `payment_attempts` (per-gateway attempt history with partial `UNIQUE (provider, provider_payment_id)`).
    3. `payment_allocations` (splits payment across `MERCHANT_ORDER`, `KHATA_ACCOUNT`, or `POS_SALE` with `allocated_paise` / `refunded_paise` tracking).
    4. `payment_webhook_events` (`UNIQUE (provider, provider_event_id)` idempotent raw webhook log).
    5. `refunds` (linked to `payment_id` and optionally `payment_allocation_id` via composite FK `(payment_allocation_id, payment_id)`, with row-locked over-refund protection).
  - Added partial `UNIQUE (khata_account_id, payment_id)` on `khata_transactions` to prevent double-crediting Khata on webhook replay or reconciliation.

### 2.6 OTP Challenge Security & Refresh-Token Rotation

- **Gap Found**: `otp_challenges` lacked schema definitions for salted hashes, attempt limits, consumption/invalidation timestamps, and active-challenge superseding. `user_sessions` stored a single `refresh_token_hash`, making it impossible to detect refresh-token theft/reuse.
- **Change Made**:
  - Defined full `otp_challenges` security columns (`otp_hash`, `otp_salt`, `attempt_count`, `max_attempts`, `consumed_at`, `invalidated_at`) and a partial unique index `UNIQUE (phone_e164, purpose) WHERE consumed_at IS NULL AND invalidated_at IS NULL`, paired with `FOR UPDATE` atomic verification.
  - Separated `user_sessions` (session family + `status = ACTIVE|REVOKED|COMPROMISED`) from **`refresh_tokens`** (`generation`, `replaced_by_id`, `used_at`, `revoked_at`, `UNIQUE (token_hash)`, `UNIQUE (session_id, generation)`) to enable immediate family revocation and `audit_logs` security alerts upon token reuse.
  - Added `users.token_version` for deterministic access/session invalidation on suspension or global sign-out.

### 2.7 PostgreSQL Row-Level Security (RLS) Defense-in-Depth

- **Gap Found**: Tenant isolation existed only at the NestJS guard/repository layer (`where: { businessId }`), leaving raw SQL, future reporting queries, or Release 9 AI read paths vulnerable to a missing `WHERE` filter.
- **Change Made**:
  - Designed non-superuser runtime role separation (`vyapar_migrator` vs. `vyapar_app` with `NOBYPASSRLS`) and `FORCE ROW LEVEL SECURITY` on all merchant-scoped tables.
  - Specified **transaction-local** `set_config('app.current_*', ..., true)` GUCs (`is_local = true`) compatible with PgBouncer transaction pooling, backed by `STABLE` UUID helper functions so PostgreSQL still uses `(business_id, ...)` B-tree indexes.
  - Defined fail-closed, context-aware `PERMISSIVE` policies distinguishing merchant staff, public storefront readers (`is_active = true AND archived_at IS NULL`), dual-party family Khata/order readers, and `SYSTEM_WORKER` / `PLATFORM_ADMIN` operations.

### 2.8 Database-Level Integrity Constraints & Appropriate Indexes

- **Gap Found**: Missing `CHECK` constraints (Indian `+91` phone format, 6-digit PIN code, GSTIN regex, slug format, invoice arithmetic equality, non-negative paise, GST rate bounds, temporal validity `expires_at > created_at`), missing partial indexes for active queues, and inconsistent leading keys on merchant-scoped indexes.
- **Change Made**:
  - Added comprehensive `CHECK` constraints across Releases 1–7, standardized leading `business_id` keys on merchant-scoped indexes, added partial indexes for hot paths (`khata_accounts` positive debtors, active `merchant_orders` queue, active `stock_reservations` expiry, active `delivery_tasks`, `pg_trgm` catalogue search), and noted R1 migration hardening for R0 tables (`audit_logs` immutability trigger, partial `outbox_events` index).

---

## 3. Additional Structural Gaps Identified & Resolved

1. **Missing Domain Tables Now Modeled**: Added explicit designs in `DATABASE_DESIGN.md` and `ER_DIAGRAM.md` for `refresh_tokens` (R1), `stock_reservations`, `carts`, `cart_items`, `merchant_order_items` (R5/R8), `payment_attempts`, `payment_allocations`, `payment_webhook_events`, `refunds` (R6), and `customer_addresses`, `delivery_partners` (R7 — previously referenced by `delivery_tasks` without being defined).
2. **`customers` -> `families` Bridge**: Added nullable `family_id -> families(id)` on `customers` and `khata_account_id` on `sales` so Release 3 POS sales integrate cleanly with Release 4 Khata.
3. **ER Diagram Readability**: Split [ER_DIAGRAM.md](file:///Users/panda11/Desktop/vyaparsetu/docs/ER_DIAGRAM.md) into three domain-aligned Mermaid diagrams (R0–R2, R3–R4, R5–R8) reflecting every revised entity, composite FK, and partial/unique constraint.

---

## 4. Explicit Assumptions & Unresolved Product Decisions (Before Starting M1)

Please review and confirm the following decisions (detailed in [DATABASE_DESIGN.md §6](file:///Users/panda11/Desktop/vyaparsetu/docs/DATABASE_DESIGN.md) and [FINANCIAL_RULES.md §3](file:///Users/panda11/Desktop/vyaparsetu/docs/FINANCIAL_RULES.md)) before Milestone 1 implementation begins:

1. **Q-DB-01 (Multi-branch Khata scope)**: Shared per `business_id` vs. separate per `store_id`?
2. **Q-DB-02 (Partial Khata reversals)**: Allow partial `REVERSAL` entries up to original `amount_paise` vs. full-amount-only reversals?
3. **Q-DB-03 (Negative Khata balance / advances)**: Allow `current_balance_paise < 0` for customer advance deposits vs. cap payments at `>= 0`?
4. **Q-DB-04 (Solo Khata customers)**: Auto-provision a 1-member `Family` for walk-in Khata customers vs. supporting customer-only Khatas?
5. **Q-DB-05 & Q-DB-06 (Membership rules)**: Can a user hold both a business-wide row (`store_id IS NULL`) and store-scoped rows? Reactivate `REVOKED` canonical rows vs. keep immutable historical rows?
6. **Q-DB-07 (Negative stock policy)**: Default `allow_negative_stock` for POS (`true` vs. `false`), and confirm POS cannot sell into `quantity_reserved` held by online orders.
7. **Q-DB-08 & Q-DB-10 (Auth / OTP / Tokens)**: Confirm India-only `+91` phone regex in DB `CHECK` constraint, and confirm strict `0s` single-use refresh-token rotation vs. short network-retry grace window.
8. **Q-DB-09 (SKU archival reuse)**: Confirm partial unique SKU/barcode `WHERE archived_at IS NULL` vs. permanent per-business reservation.

---

## 5. Pre-M1 Approval & Next Steps

Per your instructions:

- **No application code, Prisma schema changes, or migrations have been created.**
- **12 database integrity & concurrency test scenarios (`T-DB-01` through `T-DB-12`)** are specified in [DATABASE_DESIGN.md §5](file:///Users/panda11/Desktop/vyaparsetu/docs/DATABASE_DESIGN.md) for incremental implementation across Releases 1–7.
- Awaiting your approval of these revised documents and open product decisions before starting **M1 (Release 1 — Merchant Foundation)**.
