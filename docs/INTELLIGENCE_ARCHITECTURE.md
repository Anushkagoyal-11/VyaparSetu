# VyaparSetu Intelligence — Architecture & Design

> **Capability Name**: VyaparSetu Intelligence (inspired by BazaarPulse-AI concepts, adapted to VyaparSetu's neighbourhood commerce modular monolith)  
> **Primary Reference Check**: Public web lookup for `UtkarshCodecom/BazaarPulse-AI` returned no indexed public repository on GitHub as of 2026-12-16; therefore, all capability definitions below are grounded strictly in the 9 user-proposed features and VyaparSetu's confirmed M0 architecture without inventing unverified external implementation claims.  
> **Status**: Planning & Architecture Only (Milestone 0 Extension — **No code, ML models, or migrations implemented yet**)

---

## 1. Architectural Stance & Core Principles

1. **Preserve the Existing Stack**: Next.js 16 + NestJS 11 modular monolith + PostgreSQL 16 (PostGIS + RLS) + Redis 7 + BullMQ. Do **not** replace NestJS/Next.js with React + FastAPI.
2. **Zero Autonomous Mutations**: Intelligence modules and AI copilots **never** write directly to `sales`, `inventory_balances`, `stock_movements`, `product_variants.selling_price_paise`, `khata_accounts`, `khata_transactions`, `payments`, or `merchant_orders`. Every mutation requires explicit human review and runs through deterministic, RBAC-checked backend domain services.
3. **Merchant Tenant Isolation**: Every merchant's forecasts, recommendations, alert rules, copilot threads, and what-if scenarios are strictly isolated by `business_id` (`MerchantTenantGuard` + repository `businessId` filters + composite FKs + PostgreSQL RLS). Merchant A's sales or supplier prices never leak into Merchant B's insights.
4. **Tiered Complexity for a Solo Developer**: Start with deterministic TypeScript statistical forecasting inside `apps/worker` (`Release 9A`); introduce a Python ML sidecar (`Release 9C`) **only** when merchant volume and history length prove measurable accuracy gains over statistical baselines.

---

## 2. Proposed Module Boundaries

Inside the existing `apps/api` modular monolith, `apps/worker`, and shared `packages/`:

| Component                                         | Location                                                               | Responsibility                                                                                                                                        | Allowed Reads                                                                                                  | Allowed Writes                                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Forecasting & Optimization Module**             | `apps/api/src/modules/intelligence/` + `packages/intelligence-engine/` | Serves 7-day/30-day demand forecasts, ROP, safety stock, stockout risk, and what-if simulations                                                       | `intelligence_*` tables; read-only aggregates of `sales`, `inventory_balances`                                 | `intelligence_scenarios` (draft simulations)                                                                                |
| **Alerts & Recommendations Module**               | `apps/api/src/modules/intelligence/`                                   | Manages `alert_rules`, `alert_events`, and `inventory_recommendations` (`PROPOSED`, `DISMISSED`, `APPROVED`, `EXPIRED`)                               | `alert_rules`, `alert_events`, `inventory_recommendations`                                                     | `alert_rules` CRUD, recommendation status transitions (approval triggers deterministic target service via API/orchestrator) |
| **Merchant Copilot & Voice Module**               | `apps/api/src/modules/copilot/` (or `ai-insights` + `voice`)           | Multilingual chat/voice Q&A grounded in tenant-scoped SQL/tool summaries; creates draft action proposals                                              | Tenant-scoped read-only views/services (`Sales`, `Inventory`, `Khata`, `Intelligence`)                         | `copilot_sessions`, `copilot_messages`, `inventory_recommendations` (drafts only)                                           |
| **Intelligence Worker Jobs**                      | `apps/worker/src/queues/intelligence/`                                 | Nightly forecast computation, stockout risk scoring, external weather/festival signal ingestion, alert evaluation, alert dispatch via `outbox_events` | `sales`, `sale_items`, `merchant_orders`, `inventory_balances`, `stock_movements`, `external_signal_snapshots` | `demand_forecasts`, `inventory_recommendations`, `alert_events`, `external_signal_snapshots`, `outbox_events`               |
| **Optional Python ML Sidecar _(Deferred — R9C)_** | `services/ml-engine/` _(only if justified)_                            | Batch hierarchical/GBDT forecasting (`LightGBM`/`Prophet`) invoked asynchronously by `apps/worker`                                                    | Read-only PostgreSQL replica / sanitized feature batch                                                         | Returns predictions to `apps/worker` (never writes directly to core commerce tables)                                        |

---

## 3. Data Flow & Architecture Diagram

```mermaid
flowchart TB
  subgraph Core["Core Commerce Domain (Deterministic, ACID)"]
    POS["Sales & Orders<br/>(sales, merchant_orders)"]
    INV["Inventory & Stock Movements<br/>(inventory_balances, stock_movements)"]
    SUP["Suppliers & Purchase Orders"]
  end

  subgraph Ext["External Signal Providers (Cached / Rate-Limited)"]
    CAL["Indian Festival & Calendar Table<br/>(Curated / Static)"]
    WTH["Regional Weather API<br/>(Clustered by Pincode / Geo Grid)"]
    MND["Wholesale / Mandi Price Feed<br/>(Deferred R9C)"]
    LLM["LLM & Voice Provider<br/>(Cost-Capped Adapter)"]
  end

  subgraph Worker["apps/worker (BullMQ Intelligence Queues)"]
    ING["External Signal Sync Job<br/>(Daily / Scheduled)"]
    FC["Forecast & Stockout Engine<br/>(Nightly Batch + Event Trigger)"]
    ALT["Alert Evaluator<br/>(Threshold & Anomaly Rules)"]
  end

  subgraph IntelDB["Intelligence Data Plane (PostgreSQL + RLS)"]
    SIG[("external_signal_snapshots")]
    FCT[("demand_forecasts")]
    REC[("inventory_recommendations")]
    ALR[("alert_rules & alert_events")]
    COP[("copilot_sessions & scenarios")]
  end

  subgraph API["apps/api + apps/web"]
    IAPI["Intelligence & Copilot API<br/>(MerchantTenantGuard + Read-Only Tools)"]
    UI["Merchant Dashboard & Copilot UI"]
    CONFIRM["Deterministic Mutation Endpoints<br/>(e.g. Create PO / Adjust Reorder Level)"]
  end

  POS -->|"Read-Only History"| FC
  INV -->|"Censored-Stockout Adjustment"| FC
  CAL --> ING
  WTH --> ING
  MND -.->|"R9C"| ING
  ING --> SIG
  SIG --> FC
  FC --> FCT
  FC --> REC
  FCT --> ALT
  INV --> ALT
  ALT --> ALR
  ALT -->|"Enqueue via outbox_events"| UI

  FCT --> IAPI
  REC --> IAPI
  ALR --> IAPI
  LLM <-->|"Sanitized Tenant Summary Only"| IAPI
  IAPI --> COP
  IAPI --> UI
  UI -->|"Human Clicks Approve (RBAC + Idempotency)"| CONFIRM
  CONFIRM -->|"Standard Audited TX"| SUP
  CONFIRM -->|"Updates recommendation = EXECUTED"| REC
```

---

## 4. Required Database Entities (Logical Summary)

_(Full column, composite FK, and RLS specifications live in [DATABASE_DESIGN.md](./DATABASE_DESIGN.md).)_

1. **`external_signal_snapshots`** _(Platform/Shared by `geo_cluster_key`, no tenant PII)_: Stores daily weather observations/forecasts, regional festival/observance markers, and (in R9C) public mandi commodity index snapshots.
2. **`demand_forecasts`** _(Tenant-scoped by `business_id`, `store_id`, `variant_id`)_: Stores horizon (`7D`, `30D`), `forecast_date`, `predicted_qty NUMERIC(14,3)`, `lower_bound_qty`, `upper_bound_qty`, `confidence_tier`, `model_version`, and `explanation_factors (jsonb)`.
3. **`inventory_recommendations`** _(Tenant-scoped by `business_id`, `store_id`, `variant_id`)_: Stores calculated `recommended_reorder_point`, `recommended_safety_stock`, `recommended_order_qty`, `days_of_cover`, `stockout_risk_level`, `status (PROPOSED | APPROVED | EXECUTED | DISMISSED | EXPIRED)`, and `executed_reference_id` (e.g., PO ID once a human confirms).
4. **`alert_rules`** & **`alert_events`** _(Tenant-scoped by `business_id`)_: Merchant-configured thresholds (`STOCKOUT_RISK`, `SLOW_MOVING`, `SALES_DROP`, `KHATA_OVERDUE`) and deduplicated triggered alert events.
5. **`copilot_sessions`** & **`copilot_messages`** _(Tenant-scoped by `business_id`, `user_id`)_: Auditable merchant copilot conversation history, cited SQL/forecast metrics, and proposed draft payloads.
6. **`intelligence_scenarios`** _(Tenant-scoped by `business_id`, `store_id`)_: Saved "What-If" price/discount/reorder simulation inputs and computed margin/cashflow projections (never mutates live catalogue or inventory).

---

## 5. Historical Data Requirements & Forecasting Strategy

### 5.1 Minimum Historical Data & Confidence Tiers

| Merchant / SKU History          | Confidence Tier    | Forecasting Strategy                                                                                                                                                     |
| ------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`< 14` active sales days**    | `LOW` (Cold Start) | Do **not** run complex ML. Display basic current stock vs. merchant-configured `reorder_level` and store-level moving averages with an "Insufficient History" indicator. |
| **`14 – 59` active sales days** | `MEDIUM`           | Weighted Moving Average + Exponential Smoothing (`SES` / damped trend) + Day-of-Week seasonality factors (e.g., weekend vs. weekday kirana spikes).                      |
| **`60+` active sales days**     | `HIGH`             | Holt-Winters / seasonal decomposition + Indian festival/weather uplift multipliers + empirical demand-variance safety stock.                                             |

### 5.2 Censored Demand Adjustment (Critical for Kirana Accuracy)

- If a SKU had `quantity_on_hand <= 0` for 5 days, raw `sale_items` shows `0` units sold—which would falsely drag down future forecasts and cause recurring stockouts.
- The nightly feature extractor joins daily sales with `stock_movements` / daily stock state to identify **zero-stockout days** (`in_stock_fraction`) and excludes or imputes stockout days before fitting demand velocity.

### 5.3 Deterministic Inventory Math (MVP — Release 9A)

- **Mean Daily Demand ($\bar{D}$)** and **Demand Standard Deviation ($\sigma_D$)** computed in `@vyaparsetu/intelligence-engine`.
- **Lead Time ($L$)**: Derived from merchant/supplier `lead_time_days` (defaulting to a merchant-configurable fallback, flagged when estimated).
- **Safety Stock ($\text{SS}$)**: $Z_{\text{service}} \times \sigma_D \times \sqrt{L}$ (with service-level $Z$ mapped to item priority/tier, e.g., staples vs. discretionary).
- **Reorder Point ($\text{ROP}$)**: $(\bar{D} \times L) + \text{SS}$.
- **Days of Cover**: $(\text{on\_hand} - \text{reserved}) / \max(\bar{D}, \epsilon)$, driving `stockout_risk_level` (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`).

---

## 6. ML & AI Technology Recommendations (Including Python Evaluation)

### 6.1 Release 9A–9B: TypeScript-First in NestJS + BullMQ Worker

- **Time-Series & Inventory Math**: Implement in pure TypeScript (`@vyaparsetu/intelligence-engine`) executed by `apps/worker` on nightly schedules. Zero Python runtime needed; fast unit testing with Jest; shares exact `NUMERIC` / integer-paise domain types.
- **Merchant Copilot & Voice**: Use provider-abstracted LLM + Speech-to-Text adapters inside `apps/api` with strict tool-calling schemas (read-only SQL/service wrappers), per-merchant token/rate quotas in Redis, and structured JSON draft outputs.

### 6.2 Should Python Be Added as a Separate ML Component?

- **Decision**: **Defer Python until Release 9C, and adopt ONLY if quantitative triggers are met.**
- **When Python IS Justified**:
  1. Platform reaches **>= 50 active merchants** with **>= 90–180 days** of dense SKU history where cross-store/category global models (`LightGBM`, `XGBoost`, `Prophet`, or `StatsForecast`) demonstrably reduce forecast error (**>= 15% WAPE improvement** in offline backtests) compared to TypeScript Holt-Winters/smoothing.
  2. Advanced wholesale commodity price anomaly/trend modeling requires Python scientific libraries (`pandas`, `statsmodels`, `scikit-learn`).
- **How Python Must Integrate (If Adopted)**:
  - Runs as an **internal asynchronous batch worker** (`services/ml-engine/`) triggered via BullMQ/internal queue—never exposed as a public FastAPI API replacing NestJS, and never granted write access to core financial/inventory tables.

---

## 7. MVP vs. Advanced Capabilities

| Phase                               | Capabilities Included                                                                                                                                | Rationale                                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 9A: Intelligence MVP**      | 7-day & 30-day statistical demand forecast, Safety Stock & ROP, Stockout Risk Prediction, Slow-moving/Overstock Optimization, Custom Business Alerts | Zero external LLM/mandi API cost, works on local PostgreSQL sales + inventory history, directly saves merchant working capital. |
| **Phase 9B: Contextual & Copilot**  | Curated Indian Festival Calendar + Geo-Clustered Weather Intelligence, Multilingual Read-Only AI Merchant Copilot + Draft Action Proposals           | High differentiation for Indian neighbourhood stores; keeps LLM costs bounded and mutations human-approved.                     |
| **Phase 9C: Advanced Intelligence** | What-If Business Scenario Simulator, Wholesale Commodity Price Intelligence, Optional Python Global ML Sidecar                                       | Requires higher historical density, reliable wholesale feeds, and strict k-anonymity privacy safeguards.                        |

---

## 8. Security, Privacy & Cost Controls

- **No Cross-Tenant Leakage in AI Context**: Copilot prompts and forecast jobs run inside `DatabaseService` transactions with transaction-local PostgreSQL RLS GUCs (`app.current_business_id`) and explicit `businessId` predicates.
- **No Raw PII Sent to LLMs**: Strip customer phone numbers, personal names, and raw Khata PII before building LLM prompts; send aggregated SKU metrics, anonymous family counts, and store-level summaries only.
- **External API Cost Controls**:
  - Weather fetched **once per neighbourhood grid/pincode cluster per day** (cached in `external_signal_snapshots` + Redis), never per individual SKU or per merchant page load.
  - LLM copilot enforces Redis per-merchant daily token/query budgets and caches common summary responses.
- **Wholesale Price Privacy**: Never surface Merchant A's supplier invoice prices to Merchant B; wholesale intelligence uses public mandi datasets or `k`-anonymized regional aggregates (`>= 10` distinct merchants).
