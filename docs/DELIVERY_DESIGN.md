# VyaparSetu — Delivery & Multi-Store Design

## 1. Parent Orders vs. Merchant Orders

- **Release 5 (Single-Store)**: Checkout creates 1 `ParentOrder` and 1 `MerchantOrder` to preserve a clean data model from day one.
- **Release 8 (Multi-Store)**: A customer cart spanning multiple neighbourhood stores creates 1 `ParentOrder` (overall payment & customer summary) and N `MerchantOrder` records (independent merchant acceptance, packing, cancellation, and settlement).

## 2. Geospatial Service Areas (PostGIS)

- Store locations (`POINT(lng lat)` in SRID 4326) and service-area polygons/radii are stored in PostgreSQL using PostGIS.
- Discovery queries filter active stores whose service polygon or delivery radius covers the customer's address before computing distance and ETA.

## 3. Delivery Task State Machine

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> ASSIGNED: Rider accepts or dispatcher assigns
  ASSIGNED --> ARRIVED_AT_PICKUP: Rider at store
  ARRIVED_AT_PICKUP --> PICKED_UP: Merchant handoff verified
  PICKED_UP --> OUT_FOR_DELIVERY: En route to customer
  OUT_FOR_DELIVERY --> DELIVERED: OTP / POD confirmed
  CREATED --> CANCELLED
  ASSIGNED --> FAILED_ATTEMPT
  FAILED_ATTEMPT --> ASSIGNED: Reassigned
  FAILED_ATTEMPT --> RETURNED_TO_STORE
```

## 4. Optional Shared Delivery

- Multiple `MerchantOrder`s within the same `ParentOrder` (or nearby stores along a single neighbourhood corridor) may be combined into a multi-stop `DeliveryBatch` **only when** cold-chain/perishability constraints, SLA windows, and rider capacity make batching strictly better than direct dispatch.
