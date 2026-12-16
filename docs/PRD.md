# VyaparSetu — Product Requirements Document (PRD)

> **Document Status**: Milestone 0 Architecture & Project Definition  
> **Primary Source**: VyaparSetu Master Engineering Instruction / Blueprint

---

## 1. Product Vision (Confirmed)

**VyaparSetu** is a neighbourhood commerce operating system for India connecting neighbourhood merchants, customers, multi-member families, and delivery operations on one trustworthy platform.

It unifies **six product pillars**:

1. **Merchant Operating System** — onboarding, store management, catalogue, inventory, POS/billing, supplier & purchase management, CRM, sales analytics, employee management.
2. **Digital Storefront** — public merchant profile, shareable store URL & QR code, catalogue & availability, operating hours, offers/promotions, customer ordering.
3. **Family Accounts & Digital Khata** — family accounts, member roles & permissions, designated payer, merchant-specific Khata, purchase history, partial payments, monthly statements, receipts, notifications.
4. **Neighbourhood Marketplace** — nearby store discovery, product search, availability, single-store ordering initially, multi-store checkout later.
5. **Shared Delivery Network** — delivery partners, rider assignment, pickup/drop tasks, live tracking, route planning, optional shared delivery when operationally efficient.
6. **Voice & AI Intelligence (VyaparSetu Intelligence)** — _see [INTELLIGENCE_ARCHITECTURE.md](./INTELLIGENCE_ARCHITECTURE.md)_:
   - **Phase 9A (Intelligence MVP)**: 7-day & 30-day statistical demand forecasting, reorder point (ROP) & safety stock calculation, stockout risk prediction, smart inventory optimization (slow-moving/overstock), and custom business alerts.
   - **Phase 9B (Contextual & Copilot)**: Curated Indian festival + geo-clustered weather demand intelligence, multilingual AI merchant business copilot (read-only Q&A + human-confirmed draft proposals).
   - **Phase 9C (Advanced Future)**: What-if business scenario simulator, wholesale commodity price intelligence, and optional Python global ML worker if data density justifies it.

---

## 2. Confirmed Requirements vs. Assumptions

### 2.1 Confirmed Core Requirements (From Master Blueprint)

- **Single-platform modular monolith** initially with asynchronous background workers (`Next.js`, `React`, `TypeScript`, `Tailwind CSS`, `NestJS`, `Node.js`, `PostgreSQL`, `Prisma`, `PostGIS`, `Redis`, `BullMQ`, `Object Storage`, `Docker`, `pnpm`, `Turborepo`).
- **Merchant-level tenant isolation** enforced in backend authorization and database queries.
- **Explicit family-member permissions** and **designated payer** role.
- **Merchant-specific independent Khata** per family-merchant relationship.
- **Append-only financial records**: corrections happen only via reversal or adjustment entries.
- **Verified payment events** (server-side signature/status verification) before marking payments successful; never trust client-submitted payment success.
- **Idempotency** for critical mutations; **audit logging** for sensitive operations.
- **Traceable inventory movements** rather than unlogged balance overwrites.
- **Parent orders separated from merchant orders** to support future multi-store checkout cleanly.
- **AI safety boundary**: AI must never directly mutate financial records, payment statuses, stock balances, or order states; all mutations go through permission-checked deterministic backend services.

### 2.2 Working Assumptions (Require Product Approval)

| ID   | Assumption                                                                                                                                                                                                                      | Rationale                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A-01 | Primary user authentication uses Indian mobile numbers (`+91` E.164) with OTP verification.                                                                                                                                     | Matches Indian kirana/merchant and household smartphone usage; avoids password fatigue.                                              |
| A-02 | A single `User` identity may hold roles across multiple contexts (e.g., Merchant Owner at one store and Family Head at home).                                                                                                   | Real shopkeepers in neighbourhoods are also household buyers at neighbouring stores.                                                 |
| A-03 | All monetary values are stored in integer **paise** (INR × 100) and zero-decimal arithmetic is enforced in backend logic.                                                                                                       | Eliminates IEEE-754 floating-point rounding drift in Khata and POS totals.                                                           |
| A-04 | "First useful product release" for a real solo-developer pilot targets **in-store Merchant OS + POS + Family Digital Khata (Releases 1–4)**, followed immediately by **Public Storefront & Single-Store Ordering (Release 5)**. | Lets a real kirana store run daily billing, stock, and family Khata immediately while keeping solo-developer MVP delivery realistic. |
| A-05 | Khata is an interest-free informal merchant credit ledger (not an NBFC lending product).                                                                                                                                        | Avoids RBI NBFC/lending regulatory scope in MVP.                                                                                     |
| A-06 | Statistical demand forecasting requires at least `14` active sales days per SKU (`60+` for seasonality); `< 14` days falls back to cold-start heuristics and manual reorder levels.                                             | Prevents misleading ML predictions on sparse new-store data.                                                                         |
| A-07 | External weather signals are fetched per neighbourhood geo-cluster/pincode (not per store/SKU) and paired with a curated Indian festival calendar.                                                                              | Keeps external API costs near zero while preserving local relevance.                                                                 |

---

## 3. First Useful Product Release — Definition & Acceptance Criteria

Because the blueprint specifies controlled incremental releases (`Release 0` through `Release 10`), the **First Useful Product Release (MVP Stage 1: In-Store Commerce & Family Khata, covering Releases 1–4)** is defined as the smallest increment a real neighbourhood merchant and their regular families can use daily in production. **MVP Stage 2 (Release 5)** extends this to online storefront ordering.

### MVP Stage 1 Acceptance Criteria (Achievable by 1 Developer)

1. **Merchant & Store Onboarding (Release 1)**:
   - A merchant can register via OTP, create a Business and Store profile (name, address, operating hours, unique slug), and invite staff (`OWNER`, `MANAGER`, `CASHIER`, `INVENTORY_CLERK`).
   - Tenant isolation tests prove Staff A from Merchant 1 cannot read or mutate Merchant 2's data.
2. **Catalogue & Traceable Inventory (Release 2)**:
   - Merchant can create categories, products, variants (SKU/unit/pack size, selling price in paise), record opening/restock quantities, and view stock movement history.
   - Every stock balance change creates an immutable `stock_movement` record inside the same DB transaction.
3. **POS & Billing (Release 3)**:
   - Cashier can build a bill, apply item/bill discounts, select payment mode (`CASH`, `UPI_MANUAL`, `KHATA`, or split), finalize sale atomically (deducting stock, creating invoice/receipt, and posting Khata debit if applicable).
   - Retrying the same bill submission with the same `Idempotency-Key` returns the original sale without double-deducting stock or double-posting Khata.
4. **Families & Merchant-Specific Digital Khata (Release 4)**:
   - Merchant can link a customer/family account to an independent Khata ledger.
   - Family Head can add family members with explicit permissions (`DESIGNATED_PAYER`, `ADULT_MEMBER`, `DEPENDENT_MEMBER`).
   - Partial payments append a `CREDIT` ledger entry and issue a receipt; erroneous entries can only be corrected via an authorized `REVERSAL` / `ADJUSTMENT` entry (never `UPDATE`/`DELETE`).
   - Background worker generates deterministic monthly Khata statement summaries.

---

## 4. Unanswered Product Questions (For Review Before Release 1+)

1. **Khata Scoping (`Business` vs `Store`)**: If one merchant Business operates 2 physical stores, is a family's Khata shared across both branches of that Business or strictly per Store?
2. **OTP Provider & Fallback**: Which SMS/WhatsApp OTP vendor (e.g., MSG91, Gupshup, Twilio) and DLT template setup will be used in production, and is email login ever needed for back-office accountants?
3. **GST & Invoice Compliance**: Must Release 3 POS invoices support full GST tax slabs (CGST/SGST/HSN), GST Composition Scheme, or simple non-GST retail receipts first?
4. **Negative Stock Policy**: Can a cashier complete a POS bill if tracked inventory is `0` (common in kirana shops when physical shelf stock wasn't entered yet), or must negative stock be blocked vs. flagged?
5. **Khata Credit Limits & Dependent Spend Caps**: Should merchants set a credit limit per family Khata, and should Family Heads set per-order or monthly spend limits for dependent members?
6. **Public Storefront Launch Sequencing**: Should MVP pilot launch to merchants after Release 4 (in-store + Khata), or wait until Release 5 (online storefront + ordering) is also complete?
7. **Default Supplier Lead Time & Service Level (R9A)**: When supplier PO history does not exist yet, what default `lead_time_days` and target service level (e.g., 95% for staples) should ROP/safety-stock calculations assume?
8. **Copilot & Voice Quota / Monetization (R9B)**: Should LLM copilot and voice queries have a free daily quota per merchant tier to bound external inference costs?
9. **Wholesale Price Intelligence Sourcing (R9C)**: Will wholesale commodity benchmarks rely purely on public government mandi feeds (e.g., Agmarknet/e-NAM) or opt-in anonymized regional merchant aggregates?
