# VyaparSetu — Financial & Khata Ledger Rules

> **Core Principle**: Never compromise financial correctness for convenience. All monetary logic runs in deterministic backend services backed by PostgreSQL integrity constraints — never in client browsers or AI agents.

---

## 1. Confirmed Financial Rules (From Master Blueprint)

1. **Merchant-Specific Independent Khata**:
   - Each merchant's Khata relationship with a family is independent (`UNIQUE (business_id, family_id)`).
   - A family's credit balance, payment history, and statements at Merchant A are completely invisible and isolated from Merchant B.
2. **Append-Only Financial Transactions**:
   - `khata_transactions` is strictly append-only (`INSERT` only; zero `UPDATE` or `DELETE` operations).
   - Valid entry types:
     - `DEBIT` — increases amount owed by family to merchant (`signed_amount_paise > 0`, e.g., POS sale on Khata, online order on Khata).
     - `CREDIT` — decreases amount owed by family to merchant (`signed_amount_paise < 0`, e.g., cash/UPI partial payment, verified online settlement).
     - `REVERSAL` — counter-entry offsetting an earlier erroneous `DEBIT` or `CREDIT`, storing `reversal_of_id` and mandatory `reason_code`.
     - `ADJUSTMENT` — explicit authorized adjustment with mandatory `reason_code` and `AuditLog`.
3. **Correction via Reversal / Adjustment Only**:
   - Mistakes (wrong amount, wrong family, cancelled invoice) never overwrite historical rows.
   - Reversals and adjustments require explicit permission (`khata:reverse_entry`, typically `OWNER` / `MANAGER`, not basic `CASHIER`) and emit an immutable `AuditLog`.
4. **Verified Payment Events**:
   - Client-submitted payment callbacks (`success` screens from browser/UPI intent) are treated strictly as unverified hints.
   - A payment transitions to `SUCCEEDED` and posts a Khata `CREDIT` or settles a `ParentOrder` **only after** server-side raw-body HMAC webhook verification or verified gateway status query.
5. **Idempotency on All Financial Mutations**:
   - POS billing, Khata debits/credits/reversals, payment captures, and refunds require an `Idempotency-Key` persisted in `idempotency_records` inside the mutating database transaction (plus ledger/payment-level unique idempotency guards).

---

## 2. Implementation Architecture Rules

### 2.1 Integer Paise & Signed Ledger Semantics

- **Integer Paise Arithmetic**: Store and calculate all monetary values in integer **paise** (`1 INR = 100 paise`). Zero floating-point types (`FLOAT`, `DOUBLE PRECISION`, `REAL`) anywhere in database columns, financial models, or DTOs.
- **Line-Item & Tax Rounding**: Line totals computed from fractional quantities (`quantity NUMERIC(14,3) * unit_price_paise`) round half-up to the nearest integer paisa deterministically in `@vyaparsetu/financial-engine`.
- **Unambiguous Khata Sign Convention**:
  - `current_balance_paise > 0` means the **family owes the merchant** (merchant receivable).
  - `current_balance_paise < 0` means the **family holds an advance / credit balance** with the merchant (overpayment).
  - Every `khata_transactions` row stores both `amount_paise BIGINT > 0` and `signed_amount_paise BIGINT <> 0` (`abs(signed_amount_paise) = amount_paise`):
    - `DEBIT`: `signed_amount_paise = +amount_paise`
    - `CREDIT`: `signed_amount_paise = -amount_paise`
    - `REVERSAL`: `signed_amount_paise` MUST have the **strictly opposite sign** of the target `DEBIT` or `CREDIT` entry.
    - `ADJUSTMENT`: `signed_amount_paise` may be positive or negative with mandatory `reason_code`.

### 2.2 Khata Reversal, Concurrency & Immutability Controls

- **Monotonic Per-Account Sequencing**: Every `khata_transactions` row receives a gapless `sequence_no` (`last_sequence_no + 1`, `UNIQUE (khata_account_id, sequence_no)`) computed inside a PostgreSQL transaction holding `SELECT ... FOR UPDATE` on `khata_accounts`.
- **Composite Reversal Scoping**: `FOREIGN KEY (business_id, khata_account_id, reversal_of_id) REFERENCES khata_transactions(business_id, khata_account_id, id)` guarantees a reversal can never target a transaction belonging to another merchant or another Khata account.
- **Partial & Full Reversal Cap**:
  - A `REVERSAL` may target only a `DEBIT` or `CREDIT` row (never another `REVERSAL` or `ADJUSTMENT`).
  - Under the `khata_accounts` `FOR UPDATE` lock, a PostgreSQL `BEFORE INSERT` trigger verifies `COALESCE(SUM(existing reversals for reversal_of_id), 0) + NEW.amount_paise <= target.amount_paise` and opposite sign. Concurrent duplicate or over-amount reversals serialize and fail cleanly.
- **Database-Layer Append-Only Enforcement**:
  - Runtime DB role (`vyapar_app`) has `UPDATE`, `DELETE`, and `TRUNCATE` revoked on `khata_transactions` and `audit_logs`, backed by `BEFORE UPDATE OR DELETE` immutability triggers.
- **Ledger Integrity & Statement Reconciliation**:
  - `SUM(khata_transactions.signed_amount_paise)` for any `khata_account_id` must always equal `khata_accounts.current_balance_paise`, and `MAX(sequence_no) = COUNT(*) = khata_accounts.last_sequence_no`.
  - Monthly `khata_statements` record `opening_balance_paise`, `total_debits_paise`, `total_credits_paise`, `total_reversals_net_paise`, `total_adjustments_net_paise`, `closing_balance_paise`, `opening_sequence_no`, and `closing_sequence_no`, enforced by a `CHECK` constraint (`opening + debits - credits + reversals_net + adjustments_net = closing`).
- **Canonical Lock Ordering (Deadlock Prevention)**:
  - Any transaction acquiring multiple row locks (e.g., POS sale on Khata) must lock in strict order: `idempotency_records` -> `inventory_balances` (ordered by `id` ascending) -> `khata_accounts` (ordered by `id` ascending) -> `payments` / `merchant_orders`.

### 2.3 Payments, Webhook Idempotency, Allocations & Refunds

- **Separated Payment Lifecycle**:
  - `payments` represents the canonical logical payment (`INITIATED` -> `PENDING` -> `SUCCEEDED` | `FAILED` | `CANCELLED`, and `SUCCEEDED` -> `PARTIALLY_REFUNDED` | `REFUNDED`).
  - `payment_attempts` records each gateway order/payment attempt (`UNIQUE (provider, provider_payment_id)` partial where not null), preserving retry history.
  - `payment_allocations` splits a payment across one or more targets (`MERCHANT_ORDER`, `KHATA_ACCOUNT`, `POS_SALE`), enabling both split-tender POS bills and Release 8 multi-store `ParentOrder` settlements/partial refunds.
- **Webhook Deduplication & Idempotency**:
  - `payment_webhook_events` stores raw verified/unverified webhook deliveries with `UNIQUE (provider, provider_event_id)` before state transitions execute.
  - Online Khata repayments link `khata_transactions.payment_id` with `UNIQUE (khata_account_id, payment_id)` (`WHERE payment_id IS NOT NULL`) so duplicate webhook deliveries or reconciliation sweeps can never credit a Khata twice.
- **Over-Refund Prevention**:
  - Refund creation locks the parent `payments` row (`SELECT ... FOR UPDATE`) and verifies `SUM(pending + succeeded refunds) + new_refund <= payments.amount_paise` (and `<= allocation.allocated_paise - allocation.refunded_paise` when scoped to a `MerchantOrder`).

---

## 3. Working Assumptions & Unanswered Business Questions

| Topic                                | Assumed Default (For Review)                                                                                                  | Open Product Question                                                                                                               |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Multi-branch Khata scope**         | Scoped per `business_id` (`Business`), assuming branches of one shop share a ledger.                                          | Should two stores owned by the same `Business` share one Khata per family or maintain separate per-`store_id` Khatas?               |
| **Partial Khata reversals**          | Partial reversals (e.g., partial return on a Khata invoice) are supported up to the original transaction `amount_paise`.      | Should `REVERSAL` permit partial amounts, or must reversals always be full-amount-only (with `ADJUSTMENT` for partial corrections)? |
| **Advance / negative Khata balance** | `current_balance_paise < 0` is allowed so families can deposit an advance with a merchant.                                    | Should families be allowed to carry an advance credit balance (`< 0`), or should Khata payments cap at outstanding dues (`>= 0`)?   |
| **Walk-in Khata onboarding**         | Every Khata account binds to a `family_id` (solo walk-in customers auto-provision a 1-member `Family` on Khata opt-in).       | Confirm auto-provisioning a 1-member `Family` for solo Khata customers vs. allowing customer-level Khatas outside a family.         |
| **Credit limit enforcement**         | Optional soft warning when exceeding merchant-configured `credit_limit_paise`.                                                | Should exceeding a Khata credit limit hard-block POS/online Khata checkout or allow Owner override?                                 |
| **Dependent family member spending** | Only `HEAD` and `DESIGNATED_PAYER` can settle Khata; `DEPENDENT_MEMBER` Khata purchases require merchant + family permission. | Do dependent members need per-day or per-transaction spend limits (`spend_limit_paise`) configured by the Family Head?              |
| **GST & rounding**                   | Tax inclusive/exclusive line items rounded half-up to nearest paisa at line or invoice level.                                 | Which GST billing modes (non-GST receipt, regular GST, composition scheme) are required at Release 3 launch?                        |
| **Monthly statement cycle**          | Monthly statements cover calendar months (`Asia/Kolkata` timezone) generated by `apps/worker` and stored in object storage.   | Are monthly statements strictly calendar month (`1st–end`) or merchant-custom billing cycles (e.g., `5th–4th`)?                     |
