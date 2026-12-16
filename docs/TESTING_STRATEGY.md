# VyaparSetu — Testing Strategy

## 1. Testing Pyramid & Tooling

- **Unit Tests (`Jest`)**: Pure domain logic, `@vyaparsetu/validation` (`libphonenumber-js`, email, lat/lng), `@vyaparsetu/config`, `@vyaparsetu/logger`, `@vyaparsetu/shared-types` permission resolution, `@vyaparsetu/financial-engine` (Release 4+), NestJS services/pipes/guards with mocked adapters (`MemoryOtpDeliveryProvider` clearly marked as non-SMS stub).
- **Integration Tests (`Jest` + `supertest` + Real PostgreSQL/Redis)**:
  - NestJS HTTP pipeline tests (`CorrelationMiddleware`, `ZodValidationPipe`, `AllExceptionsFilter`, `ResponseEnvelopeInterceptor`).
  - **Real PostgreSQL + Redis Integration Tests** (never mocking Prisma when verifying DB constraints, OTP `FOR UPDATE`, concurrent refresh rotation/reuse detection, business+owner transactional creation, composite FKs, PostGIS coordinates, or Phase 3 `vyapar_app` RLS policies).
- **End-to-End Tests (`Playwright`)**: Critical browser journeys in `apps/web` (health shell, merchant onboarding, POS checkout, Khata payment, public storefront order).

---

## 2. Mandatory Verification Gates Per Feature

No release or feature is considered complete unless all applicable categories below pass:

1. **Tenant Isolation Tests (Release 1+)**:
   - Negative tests proving an authenticated user from Merchant A receives `403` / `404` when attempting to read, update, or delete Merchant B's stores, products, inventory, POS sales, or Khata accounts.
   - Negative tests proving `CASHIER` cannot perform `OWNER`-only actions (`staff:manage`, `khata:reverse_entry`).
2. **Financial & Concurrency Invariants (Release 3+)**:
   - **Idempotency replay test**: Submitting the same `Idempotency-Key` twice executes the financial/stock mutation once and returns the cached response; reusing the key with a different body returns `409 IDEMPOTENCY_CONFLICT`.
   - **Concurrent Khata write test**: Two parallel Khata transactions on the same account serialize cleanly via `SELECT ... FOR UPDATE` with exact `balance_after_paise` and zero lost updates.
   - **Append-only enforcement**: Verify ledger corrections create linked `REVERSAL`/`ADJUSTMENT` rows and never mutate historical rows.
   - **Zero-trust payment webhook test**: Unsigned or tampered payment webhooks are rejected (`401`/`400`), and duplicate valid webhooks settle once.
3. **Inventory Traceability Tests (Release 2+)**:
   - Assert `SUM(stock_movements.quantity_delta) == inventory_balances.quantity_on_hand` after mixed restocks, sales, and adjustments.
4. **Intelligence & AI Safety Verification Gates (Release 9+)**:
   - **Pure-Math Forecast & ROP Unit Tests (`@vyaparsetu/intelligence-engine`)**: Deterministic tests for 7d/30d forecasts, censored-stockout day correction, safety stock, ROP, and cold-start (`< 14` days) fallback.
   - **Zero-Autonomous-Mutation Gate**: Integration/permission tests proving Intelligence & Copilot services cannot write to `inventory_balances`, `product_variants`, `khata_transactions`, `sales`, or `merchant_orders`; approving a recommendation invokes the deterministic target service with `MerchantTenantGuard` + `Idempotency-Key` + `AuditLog`.
   - **Intelligence Tenant Isolation & PII Strip Tests**: Cross-tenant tests proving Merchant A cannot read Merchant B's `demand_forecasts`, `inventory_recommendations`, `alert_events`, `copilot_sessions`, or `intelligence_scenarios`, and unit tests verifying raw customer phone/name PII is stripped from LLM prompt payloads.
   - **Backtest Gate (Before Optional Python Sidecar in R9C)**: Offline WAPE/MAE comparison demonstrating Python ML models materially outperform TypeScript statistical baselines before adding a Python runtime.
5. **CI Gate (`.github/workflows/ci.yml`)**:
   - `pnpm db:generate` -> `pnpm lint` -> `pnpm typecheck` -> `pnpm test` -> `pnpm test:integration` -> `pnpm build`.
