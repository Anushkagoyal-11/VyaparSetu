# VyaparSetu — Risk Register & Open Questions

## 1. Technical, Financial & Security Risks

| ID       | Risk                                                                                  | Category             | Likelihood | Impact   | Mitigation                                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------- | -------------------- | ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **R-01** | **Cross-tenant data leak** via missing `business_id` filter on a query-by-ID endpoint | Security             | Medium     | Critical | Enforce `MerchantTenantGuard` + mandatory `businessId` parameter in all repository methods + automated cross-tenant negative integration tests in every module.             |
| **R-02** | **Double-billing or double-Khata debit** from flaky mobile networks / retries         | Financial            | High       | Critical | Require `Idempotency-Key` backed by `idempotency_records` inside DB transactions on POS, Khata, order, and payment endpoints.                                               |
| **R-03** | **Khata balance race condition** on concurrent family purchases + payment             | Financial            | Medium     | High     | Acquire `SELECT ... FOR UPDATE` row lock on `khata_accounts` inside PostgreSQL transaction before computing `balance_after_paise`.                                          |
| **R-04** | **Spoofed payment webhook or client callback** marking Khata/orders paid              | Financial / Security | Medium     | Critical | Never trust client payment status; verify raw-body HMAC signatures (`timingSafeEqual`) + run nightly reconciliation in `apps/worker`.                                       |
| **R-05** | **OTP SMS pumping / brute-force abuse**                                               | Security / Cost      | High       | Medium   | Redis sliding-window rate limits per phone & IP, salted OTP hashes, max 5 verify attempts, CAPTCHA/cooldown escalation if abused.                                           |
| **R-06** | **Out-of-sync PostgreSQL & BullMQ** on crash between DB commit and queue push         | Reliability          | Medium     | High     | Transactional outbox (`outbox_events`) written inside the domain DB transaction and relayed idempotently to BullMQ.                                                         |
| **R-07** | **Scope explosion for a solo developer** across 6 pillars                             | Delivery             | High       | High     | Strict adherence to controlled Releases `0` -> `10`, no premature microservices, and staging MVP pilot at Releases 1–4 before online delivery/AI.                           |
| **R-08** | **AI hallucination / prompt injection mutating commerce state**                       | AI Safety            | Medium     | Critical | AI modules have read-only data access and can only emit draft proposals; humans must confirm via standard RBAC endpoints.                                                   |
| **R-09** | **Missing local Docker / Playwright binaries on dev host**                            | DevOps               | Current    | Low      | Documented in [RUNBOOK.md](./RUNBOOK.md); CI runs full lint/typecheck/unit/integration/build, while local container & E2E verification awaits Docker/Chromium installation. |

---

## 2. Unanswered Product Questions Requiring Stakeholder Approval

| ID       | Question                                                                                                                                         | Impacted Releases |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| **Q-01** | For multi-branch businesses, is a family's Khata scoped per `Business` or per `Store`?                                                           | Release 4         |
| **Q-02** | Which SMS/WhatsApp OTP provider (and Indian DLT sender ID/templates) will be used in production? Is email/password login needed for accountants? | Release 1         |
| **Q-03** | Should Release 3 POS support non-GST retail receipts first, or full GST slabs (CGST/SGST/HSN) + Composition Scheme?                              | Release 3         |
| **Q-04** | Should POS allow billing when tracked inventory is `0` (with warning/negative stock flag) or strictly block negative stock?                      | Releases 2–3      |
| **Q-05** | Are Khata credit limits hard-blocking or soft-warning, and do `DEPENDENT_MEMBER` family roles require configurable spend caps?                   | Release 4         |
| **Q-06** | Should the first live merchant pilot launch after Release 4 (in-store OS + POS + Khata) or wait for Release 5 (online storefront + ordering)?    | Releases 4–5      |
| **Q-07** | Which payment gateway (Razorpay, Cashfree, PhonePe) is preferred for Release 6 UPI/online collections?                                           | Release 6         |
