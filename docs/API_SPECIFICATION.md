# VyaparSetu — API Specification

## 1. Global API Conventions

- **Protocol & Versioning**: REST over HTTPS with mandatory URI versioning `/api/v1/...`.
- **Correlation Tracking**: Accepts optional `x-correlation-id` (or `x-request-id`) header; generates UUID if absent; echoes `x-correlation-id` in response headers and `meta.requestId`.
- **Request Validation**: All query/path/body inputs validated at the controller boundary via `ZodValidationPipe` using schemas from `@vyaparsetu/validation`. Unknown fields are stripped or rejected per schema.
- **Pagination**: List endpoints accept `?page=1&limit=20` (`limit` clamped to `1..100`) and return `meta.pagination`.
- **Idempotency**: Mutating financial, inventory-deduction, and order endpoints require `Idempotency-Key` header (`8–128` chars matching `^[a-zA-Z0-9_.:-]+$`).

## 2. Standard Response & Error Conventions

### Success Envelope (`2xx`)

```json
{
  "success": true,
  "data": {},
  "meta": {
    "requestId": "corr-uuid",
    "timestamp": "2026-12-10T10:00:00.000Z",
    "pagination": {
      "page": 1,
      "limit": 20,
      "totalItems": 42,
      "totalPages": 3
    }
  }
}
```

### Error Envelope (`4xx` / `5xx`)

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Input validation failed",
    "details": [{ "field": "phone", "message": "Must be a valid Indian mobile number" }]
  },
  "meta": {
    "requestId": "corr-uuid",
    "timestamp": "2026-12-10T10:00:00.000Z"
  }
}
```

| HTTP Status | `ErrorCode`                         | Usage                                                                                    |
| ----------- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `400`       | `VALIDATION_ERROR`                  | Zod schema or malformed input failure                                                    |
| `401`       | `UNAUTHORIZED`                      | Missing, expired, or revoked access token                                                |
| `403`       | `FORBIDDEN`                         | Authenticated actor lacks merchant membership, role permission, or family permission     |
| `404`       | `NOT_FOUND`                         | Resource missing (or belongs to another tenant — never leak existence across tenants)    |
| `409`       | `CONFLICT` / `IDEMPOTENCY_CONFLICT` | Duplicate unique slug/SKU, invalid state transition, or idempotency key payload mismatch |
| `429`       | `RATE_LIMITED`                      | OTP or login throttling triggered                                                        |
| `503`       | `DEPENDENCY_UNAVAILABLE`            | PostgreSQL, Redis, or BullMQ unreachable on `/health/ready`                              |
| `500`       | `INTERNAL_ERROR`                    | Unexpected unhandled error (stack traces never sent to client)                           |

---

## 3. Release 0 Endpoints (_Implemented_)

- `GET /api/v1/health/live` — Process liveness (`200`).
- `GET /api/v1/health/ready` — Dependency readiness checking PostgreSQL, Redis, and BullMQ (`200` or `503`).

---

## 4. Planned API Domains (Releases 1–10)

| Domain                    | Base Path                                                                                  | Auth & Permission Model                                            | Key Capabilities                                                                                     | Release  |
| ------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- | -------- |
| **Auth & Sessions**       | `/api/v1/auth/*`                                                                           | Public (rate-limited) / Bearer JWT                                 | OTP request, OTP verify, refresh token rotation, logout                                              | R1       |
| **Users**                 | `/api/v1/users/me`                                                                         | Authenticated User                                                 | Profile read/update, active merchant/family memberships                                              | R1       |
| **Merchants & Stores**    | `/api/v1/merchants/*`, `/api/v1/merchants/:merchantId/stores/*`                            | `MerchantTenantGuard` + `store:read`/`store:write`, `staff:manage` | Business onboarding, store profile/hours, staff invites & roles                                      | R1       |
| **Catalogue & Inventory** | `/api/v1/merchants/:merchantId/catalogue/*`, `/inventory/*`                                | `MerchantTenantGuard` + `catalogue:*`, `inventory:adjust`          | Categories, products, variants, stock adjustments, movement history                                  | R2       |
| **POS & Sales**           | `/api/v1/merchants/:merchantId/pos/sales`                                                  | `MerchantTenantGuard` + `pos:bill` + `Idempotency-Key`             | Atomic billing, invoice generation, daily sales summary                                              | R3       |
| **Customers & Khata**     | `/api/v1/merchants/:merchantId/customers/*`, `/khata/*`                                    | `MerchantTenantGuard` + `khata:*` + `Idempotency-Key`              | Customer CRM, Khata ledger entries, partial payments, reversals (`khata:reverse_entry`)              | R4       |
| **Families**              | `/api/v1/families/*`                                                                       | Authenticated User + `FamilyMemberGuard`                           | Family creation, member roles (`HEAD`, `DESIGNATED_PAYER`), family Khata view & statements           | R4       |
| **Storefront & Orders**   | `/api/v1/storefront/:slug/*`, `/api/v1/orders/*`, `/api/v1/merchants/:merchantId/orders/*` | Public read (storefront) / Customer auth / `MerchantTenantGuard`   | Storefront catalogue, cart, single-store checkout (`ParentOrder` + `MerchantOrder`), order lifecycle | R5 / R8  |
| **Payments & Webhooks**   | `/api/v1/payments/*`, `/api/v1/webhooks/payments/:provider`                                | Auth + `Idempotency-Key` / Raw-body HMAC signature                 | Payment intent creation, verified webhook settlement, refunds                                        | R6       |
| **Location & Delivery**   | `/api/v1/discovery/*`, `/api/v1/delivery/*`                                                | Public/Customer discovery; Rider/Dispatcher guards                 | PostGIS nearby search, service area checks, delivery task lifecycle                                  | R7 / R8  |
| **Voice, AI & Admin**     | `/api/v1/ai/*`, `/api/v1/admin/*`                                                          | Strict RBAC (`PLATFORM_ADMIN` / `OWNER`)                           | Read-only insights, draft proposals (confirm-required), disputes, audits                             | R9 / R10 |
