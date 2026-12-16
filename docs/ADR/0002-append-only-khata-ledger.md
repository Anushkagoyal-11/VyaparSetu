# ADR 0002: Append-Only Khata Ledger with Reversal/Adjustment Entries

- **Status**: Accepted
- **Date**: 2026-12-10

## Context

Neighbourhood merchants and families rely on Digital Khata for ongoing credit relationships. Mutable balance fields or editable transaction rows destroy auditability and lead to customer-merchant disputes.

## Decision

- Store all monetary amounts as integer paise (`BIGINT`/`INTEGER`).
- Keep each merchant's Khata relationship with a family isolated (`unique(merchant_id, family_id)`).
- Make `khata_transactions` strictly append-only; corrections must append `REVERSAL` or `ADJUSTMENT` rows linked to the original transaction ID and logged to `audit_logs`.

## Consequences

- Complete financial auditability and deterministic monthly statement reconstruction.
- Slightly higher query/write discipline (row-level locking on `khata_accounts` during writes).
