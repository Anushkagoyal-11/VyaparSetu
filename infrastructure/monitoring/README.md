# VyaparSetu Observability & Monitoring Baseline

## Structured Logging

- All backend services (`@vyaparsetu/api`, `@vyaparsetu/worker`) emit JSON logs via `@vyaparsetu/logger` (`pino`).
- Every HTTP request and BullMQ job carries a `correlationId` (`x-correlation-id` header).
- Sensitive fields (`authorization`, `cookie`, `password`, `otp`, `token`, `secret`, `apiKey`) are redacted before serialization.

## Health & Readiness Probes

- API Liveness: `GET /api/v1/health/live`
- API Readiness: `GET /api/v1/health/ready` (verifies PostgreSQL `SELECT 1`, Redis `PING`, and BullMQ client connectivity)
- Worker Liveness / Readiness: `GET :4002/health/live` and `GET :4002/health/ready`
- Web Liveness: `GET /api/health`

## Planned Metrics (Release 1+)

- HTTP request latency histograms by route and status code
- BullMQ queue depth, job duration, retry counts, and dead-letter counts
- Database connection pool saturation and slow-query threshold alerts
- Payment webhook verification failures and Khata ledger discrepancy alerts
