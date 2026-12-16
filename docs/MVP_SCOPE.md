# VyaparSetu — MVP Scope Definition

> **Purpose**: Establish explicit boundaries between **MVP Stage 1 (Releases 1–4)**, **MVP Stage 2 (Release 5–7)**, and **Post-MVP (Releases 8–10)** so a single developer can deliver verified, production-safe increments without scope creep.

---

## 1. Scope Matrix by Pillar

| Pillar                    | MVP Stage 1 (R1–R4: In-Store Pilot)                                                                                                                              | MVP Stage 2 (R5–R7: Online & Delivery)                                                                                        | Post-MVP (R8–R10: Network & AI)                                                              |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| **1. Merchant OS**        | OTP auth, Business & Store profile, staff RBAC, Categories/Products/Variants, Inventory movements, POS billing, Basic daily sales summary                        | Merchant order fulfilment queue, online settlement reports                                                                    | Supplier POs & GRNs, advanced cohort analytics, multi-branch rollups                         |
| **2. Digital Storefront** | Store slug reserved at onboarding                                                                                                                                | Public store page (`/s/:slug`), QR code, hours, live availability, single-store ordering                                      | Offers/coupons engine, festive banners, custom promotions                                    |
| **3. Family & Khata**     | Customer CRM, Family accounts, Member roles & permissions, Designated payer, Merchant-specific append-only Khata, Partial payments, Monthly statements, Receipts | Online Khata settlement via verified gateway webhooks, automated statement notifications                                      | Family spend budgets, scheduled auto-reminders, recurring baskets                            |
| **4. Marketplace**        | _Out of scope_                                                                                                                                                   | PostGIS nearby store discovery, product search, single-store checkout (`ParentOrder` + `MerchantOrder` 1:1)                   | Multi-store cart & checkout (`ParentOrder` -> N `MerchantOrder`s)                            |
| **5. Delivery Network**   | _Out of scope_ (in-store pickup/walk-in only)                                                                                                                    | Store coordinates, customer addresses, service areas, delivery partner onboarding, delivery task assignment & status tracking | Route optimization, optional shared/batched delivery across stores                           |
| **6. Voice & AI**         | _Out of scope_                                                                                                                                                   | _Out of scope_                                                                                                                | Voice search/messaging, multilingual assistant, demand forecasting, approval-gated workflows |

---

## 2. Explicit Non-Goals for Early Releases

To protect quality and financial correctness:

- **No microservices, Kafka, or Kubernetes** during Releases 0–7.
- **No direct AI writes** to inventory, orders, payments, or Khata in any release.
- **No lending, interest calculation, or BNPL underwriting** on Khata accounts.
- **No multi-store checkout** until single-store ordering (Release 5) and payment reconciliation (Release 6) are proven stable in production.
- **No automatic shared delivery batching** until single-store delivery state transitions and SLA metrics exist (Release 7+).

---

## 3. Solo-Developer Feasibility Guardrails

- **One UI codebase (`apps/web`)**: Responsive Next.js App Router supporting Merchant Dashboard, POS, Storefront, and Family Portal via role-aware routes rather than building separate native mobile apps upfront.
- **Single source of truth (`PostgreSQL`)**: Avoid adding Elasticsearch or separate analytics warehouses until PostgreSQL full-text/trigram search (`pg_trgm`) and indexed queries show measurable bottlenecks.
- **Provider abstractions**: Wrap SMS/OTP, Payment Gateway, and Object Storage behind clean NestJS interfaces so local/test runs use deterministic stubs without changing domain logic.
