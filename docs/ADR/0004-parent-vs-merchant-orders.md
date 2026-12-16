# ADR 0004: Separate ParentOrder and MerchantOrder Entities

- **Status**: Accepted
- **Date**: 2026-12-10

## Context

Single-store checkout launches in Release 5, while multi-store checkout arrives in Release 8. Retrofitting a single `orders` table to support multi-store partial cancellations, independent store acceptance, and split settlements would cause breaking migrations.

## Decision

Model `ParentOrder` (customer-facing checkout & payment container) separately from `MerchantOrder` (store-scoped fulfilment, state transitions, and settlement unit) starting in Release 5 (with 1-to-1 cardinality initially, expanding to 1-to-N in Release 8).

## Consequences

- Clean merchant tenant isolation on all store order dashboards.
- Smooth transition from single-store to multi-store commerce without rewriting order history.
