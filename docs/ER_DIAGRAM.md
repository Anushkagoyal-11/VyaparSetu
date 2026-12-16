# VyaparSetu — Entity Relationship Diagram

> **Release Status**: `AUDIT_LOGS`, `IDEMPOTENCY_RECORDS`, and `OUTBOX_EVENTS` are implemented in Release 0 (`packages/database/prisma/schema.prisma`). All other entities are planned for incremental release-by-release migrations across Releases 1–8.  
> **Keying Convention**: Every merchant-scoped parent table carries a `UK(business_id, id)` (and `UK(business_id, store_id, id)` where store-scoped) so child foreign keys enforce tenant consistency at the PostgreSQL layer.

---

## 1. Foundation, Identity, Tenancy, Catalogue & Inventory (Releases 0–2)

```mermaid
erDiagram
  AUDIT_LOGS {
    uuid id PK
    uuid actor_id
    varchar actor_type
    uuid merchant_id
    varchar action
    varchar resource_type
    varchar resource_id
    varchar correlation_id
    varchar ip_address
    jsonb metadata
    timestamptz created_at
  }

  IDEMPOTENCY_RECORDS {
    uuid id PK
    varchar scope "UK(scope, key)"
    varchar key "UK(scope, key)"
    varchar request_hash
    enum status
    int response_status
    jsonb response_body
    timestamptz locked_at
    timestamptz expires_at
  }

  OUTBOX_EVENTS {
    uuid id PK
    varchar aggregate_type
    varchar aggregate_id
    varchar event_type
    jsonb payload
    enum status
    int attempts
    timestamptz available_at
  }

  USERS {
    uuid id PK
    varchar phone_e164 UK
    varchar email UK "partial where not null"
    varchar full_name
    enum platform_role
    enum status
    int token_version
  }

  OTP_CHALLENGES {
    uuid id PK
    varchar phone_e164 "partial UK(phone_e164, purpose)"
    varchar purpose
    varchar otp_hash
    varchar otp_salt
    int attempt_count
    int max_attempts
    enum delivery_status
    int delivery_attempts
    timestamptz sent_at
    timestamptz expires_at
    timestamptz consumed_at
    timestamptz invalidated_at
  }

  USER_SESSIONS {
    uuid id PK "UK(user_id, id)"
    uuid user_id FK
    varchar device_name
    varchar device_type
    enum status "ACTIVE|REVOKED|COMPROMISED"
    timestamptz revoked_at
    varchar revoked_reason
    timestamptz expires_at
  }

  REFRESH_TOKENS {
    uuid id PK
    uuid session_id FK "composite FK(user_id, session_id)"
    uuid user_id FK
    varchar token_hash UK
    int generation "UK(session_id, generation)"
    uuid replaced_by_id FK
    timestamptz used_at
    timestamptz revoked_at
    timestamptz expires_at
  }

  BUSINESSES {
    uuid id PK
    uuid owner_user_id FK
    varchar legal_name
    varchar trade_name
    varchar gstin UK "partial where not null"
    boolean is_active
  }

  STORES {
    uuid id PK "UK(business_id, id)"
    uuid business_id FK
    varchar slug UK
    varchar name
    char_6 pincode
    geography location "nullable Point 4326"
    boolean is_active
  }

  MERCHANT_MEMBERSHIPS {
    uuid id PK
    uuid business_id FK "NULLS NOT DISTINCT UK(business_id, store_id, user_id)"
    uuid store_id FK "composite FK(business_id, store_id) MATCH SIMPLE"
    uuid user_id FK
    enum role
    jsonb permissions "nullable; NULL = role default"
    enum status
  }

  CATEGORIES {
    uuid id PK "UK(business_id, id)"
    uuid business_id FK
    uuid parent_id FK "composite FK(business_id, parent_id)"
    varchar slug "UK(business_id, slug)"
    varchar name
    int sort_order
  }

  PRODUCTS {
    uuid id PK "UK(business_id, id)"
    uuid business_id FK
    uuid category_id FK "composite FK(business_id, category_id)"
    varchar name
    varchar hsn_code
    int gst_rate_bps
    boolean is_active
  }

  PRODUCT_VARIANTS {
    uuid id PK "UK(business_id, id)"
    uuid business_id FK
    uuid product_id FK "composite FK(business_id, product_id)"
    varchar sku "partial UK(business_id, sku)"
    varchar barcode "partial UK(business_id, barcode)"
    enum unit_of_measure
    numeric_14_3 pack_size
    boolean allow_fractional_qty
    numeric_14_3 qty_step
    bigint selling_price_paise
  }

  INVENTORY_BALANCES {
    uuid id PK "UK(business_id, store_id, id)"
    uuid business_id FK
    uuid store_id FK "composite FK(business_id, store_id)"
    uuid variant_id FK "composite FK(business_id, variant_id)"
    numeric_14_3 quantity_on_hand
    numeric_14_3 quantity_reserved
    boolean allow_negative_stock
  }

  STOCK_MOVEMENTS {
    uuid id PK
    uuid business_id FK
    uuid store_id FK
    uuid inventory_balance_id FK "composite FK(business_id, store_id, inventory_balance_id)"
    uuid variant_id FK "composite FK(business_id, store_id, variant_id)"
    enum movement_type
    numeric_14_3 on_hand_delta
    numeric_14_3 on_hand_after
    numeric_14_3 reserved_delta
    numeric_14_3 reserved_after
    enum actor_type "USER|SYSTEM|WORKER"
    uuid actor_user_id FK
    uuid supplier_id FK "composite FK(business_id, supplier_id)"
    varchar idempotency_key
  }

  SUPPLIERS {
    uuid id PK "UK(business_id, id)"
    uuid business_id FK
    varchar name
    varchar phone_e164
    varchar gstin
  }

  USERS ||--o{ USER_SESSIONS : "opens"
  USER_SESSIONS ||--|{ REFRESH_TOKENS : "rotates"
  REFRESH_TOKENS ||--o| REFRESH_TOKENS : "replaces"
  USERS ||--o{ BUSINESSES : "owns"
  USERS ||--o{ MERCHANT_MEMBERSHIPS : "holds"
  BUSINESSES ||--o{ STORES : "owns"
  BUSINESSES ||--o{ MERCHANT_MEMBERSHIPS : "grants"
  STORES ||--o{ MERCHANT_MEMBERSHIPS : "scopes"
  BUSINESSES ||--o{ CATEGORIES : "owns"
  CATEGORIES ||--o{ CATEGORIES : "nests"
  BUSINESSES ||--o{ PRODUCTS : "owns"
  CATEGORIES ||--o{ PRODUCTS : "groups"
  PRODUCTS ||--|{ PRODUCT_VARIANTS : "defines"
  STORES ||--o{ INVENTORY_BALANCES : "tracks"
  PRODUCT_VARIANTS ||--o{ INVENTORY_BALANCES : "stocked_in"
  INVENTORY_BALANCES ||--o{ STOCK_MOVEMENTS : "logs"
  SUPPLIERS ||--o{ STOCK_MOVEMENTS : "supplies"
```

---

## 2. POS, Customers, Families & Digital Khata (Releases 3–4)

```mermaid
erDiagram
  CUSTOMERS {
    uuid id PK "UK(business_id, id)"
    uuid business_id FK
    uuid user_id FK
    uuid family_id FK
    varchar name
    varchar phone_e164 "UK(business_id, phone_e164)"
  }

  FAMILIES {
    uuid id PK
    uuid head_user_id FK
    varchar display_name
  }

  FAMILY_MEMBERS {
    uuid id PK
    uuid family_id FK
    uuid user_id FK "UK(family_id, user_id)"
    enum role
    jsonb permissions
    bigint spend_limit_paise
    enum status
  }

  KHATA_ACCOUNTS {
    uuid id PK "UK(business_id, id)"
    uuid business_id FK "UK(business_id, family_id)"
    uuid family_id FK "UK(business_id, family_id)"
    bigint current_balance_paise
    bigint last_sequence_no
    bigint credit_limit_paise
    enum status
  }

  KHATA_TRANSACTIONS {
    uuid id PK "UK(business_id, khata_account_id, id)"
    uuid business_id FK
    uuid khata_account_id FK "composite FK(business_id, khata_account_id)"
    bigint sequence_no "UK(khata_account_id, sequence_no)"
    enum entry_type "DEBIT|CREDIT|REVERSAL|ADJUSTMENT"
    bigint amount_paise
    bigint signed_amount_paise
    bigint balance_after_paise
    uuid reversal_of_id FK "composite FK(business_id, khata_account_id, reversal_of_id)"
    uuid sale_id FK "composite FK(business_id, sale_id)"
    uuid payment_id "partial UK(khata_account_id, payment_id)"
    varchar reason_code
    enum actor_type
    uuid actor_user_id FK
    varchar idempotency_key "UK(khata_account_id, idempotency_key)"
  }

  KHATA_STATEMENTS {
    uuid id PK
    uuid business_id FK
    uuid khata_account_id FK "composite FK(business_id, khata_account_id)"
    int period_year "UK(khata_account_id, period_year, period_month)"
    int period_month
    bigint opening_balance_paise
    bigint total_debits_paise
    bigint total_credits_paise
    bigint total_reversals_net_paise
    bigint total_adjustments_net_paise
    bigint closing_balance_paise
    bigint opening_sequence_no
    bigint closing_sequence_no
    varchar pdf_object_key
  }

  SALES {
    uuid id PK "UK(business_id, store_id, id)"
    uuid business_id FK
    uuid store_id FK "composite FK(business_id, store_id)"
    varchar invoice_number "UK(business_id, store_id, invoice_number)"
    uuid cashier_user_id FK
    uuid customer_id FK "composite FK(business_id, customer_id)"
    uuid family_id FK
    uuid khata_account_id FK "composite FK(business_id, khata_account_id)"
    bigint subtotal_paise
    bigint discount_paise
    bigint tax_paise
    bigint total_paise
    enum status
    varchar idempotency_key
  }

  SALE_ITEMS {
    uuid id PK
    uuid business_id FK
    uuid sale_id FK "composite FK(business_id, sale_id)"
    uuid variant_id FK "composite FK(business_id, variant_id)"
    numeric_14_3 quantity
    varchar unit_snapshot
    bigint unit_price_paise
    bigint discount_paise
    bigint tax_paise
    bigint line_total_paise
  }

  FAMILIES ||--|{ FAMILY_MEMBERS : "contains"
  FAMILIES ||--o{ CUSTOMERS : "links"
  FAMILIES ||--o{ KHATA_ACCOUNTS : "isolated_per_merchant"
  KHATA_ACCOUNTS ||--o{ KHATA_TRANSACTIONS : "append_only_ledger"
  KHATA_TRANSACTIONS ||--o{ KHATA_TRANSACTIONS : "partially_or_fully_reverses"
  KHATA_ACCOUNTS ||--o{ KHATA_STATEMENTS : "summarizes"
  CUSTOMERS ||--o{ SALES : "purchases"
  KHATA_ACCOUNTS ||--o{ SALES : "credits"
  SALES ||--|{ SALE_ITEMS : "itemizes"
  SALES ||--o{ KHATA_TRANSACTIONS : "posts"
```

---

## 3. Carts, Orders, Reservations, Payments & Delivery (Releases 5–8)

```mermaid
erDiagram
  CARTS {
    uuid id PK
    uuid user_id FK "partial UK(user_id) ACTIVE"
    uuid family_id FK
    enum status
  }

  CART_ITEMS {
    uuid id PK
    uuid cart_id FK
    uuid business_id FK
    uuid store_id FK "composite FK(business_id, store_id)"
    uuid variant_id FK "composite FK(business_id, variant_id)"
    numeric_14_3 quantity
  }

  PARENT_ORDERS {
    uuid id PK
    varchar order_number UK
    uuid customer_user_id FK
    uuid family_id FK
    uuid delivery_address_id FK
    enum payment_mode
    bigint grand_total_paise
    enum status
    varchar idempotency_key
  }

  MERCHANT_ORDERS {
    uuid id PK "UK(business_id, store_id, id)"
    uuid parent_order_id FK
    uuid business_id FK
    uuid store_id FK "composite FK(business_id, store_id)"
    varchar sub_order_number "UK(business_id, store_id, sub_order_number)"
    enum status
    bigint subtotal_paise
    bigint discount_paise
    bigint delivery_fee_paise
    bigint tax_paise
    bigint total_paise
  }

  MERCHANT_ORDER_ITEMS {
    uuid id PK
    uuid business_id FK
    uuid merchant_order_id FK "composite FK(business_id, merchant_order_id)"
    uuid variant_id FK "composite FK(business_id, variant_id)"
    numeric_14_3 quantity
    varchar unit_snapshot
    bigint unit_price_paise
    bigint line_total_paise
  }

  STOCK_RESERVATIONS {
    uuid id PK
    uuid business_id FK
    uuid store_id FK
    uuid inventory_balance_id FK "composite FK(business_id, store_id, inventory_balance_id)"
    uuid variant_id FK "composite FK(business_id, store_id, variant_id)"
    uuid merchant_order_id FK "composite FK(business_id, store_id, merchant_order_id)"
    numeric_14_3 reserved_qty
    enum status "ACTIVE|CONSUMED|RELEASED|EXPIRED"
    timestamptz expires_at
  }

  PAYMENTS {
    uuid id PK
    uuid payer_user_id FK
    enum target_type "PARENT_ORDER|KHATA_ACCOUNT|POS_SALE"
    uuid parent_order_id FK
    uuid khata_account_id FK
    uuid sale_id FK
    uuid business_id FK
    bigint amount_paise
    bigint refunded_amount_paise
    enum status
    varchar idempotency_key
  }

  PAYMENT_ATTEMPTS {
    uuid id PK
    uuid payment_id FK
    int attempt_no "UK(payment_id, attempt_no)"
    varchar provider
    varchar provider_order_id
    varchar provider_payment_id "partial UK(provider, provider_payment_id)"
    varchar payment_method
    enum status
  }

  PAYMENT_ALLOCATIONS {
    uuid id PK "UK(id, payment_id)"
    uuid payment_id FK
    enum target_type "MERCHANT_ORDER|KHATA_ACCOUNT|POS_SALE"
    uuid business_id FK
    uuid merchant_order_id FK "composite FK(business_id, merchant_order_id)"
    uuid khata_account_id FK "composite FK(business_id, khata_account_id)"
    uuid sale_id FK "composite FK(business_id, sale_id)"
    bigint allocated_paise
    bigint refunded_paise
  }

  PAYMENT_WEBHOOK_EVENTS {
    uuid id PK
    varchar provider "UK(provider, provider_event_id)"
    varchar provider_event_id "UK(provider, provider_event_id)"
    varchar event_type
    varchar provider_payment_id
    boolean signature_verified
    jsonb payload
    enum processing_status
  }

  REFUNDS {
    uuid id PK
    uuid payment_id FK
    uuid payment_allocation_id FK "composite FK(payment_allocation_id, payment_id)"
    uuid business_id FK
    varchar provider
    varchar provider_refund_id "partial UK(provider, provider_refund_id)"
    bigint amount_paise
    enum status
    uuid initiated_by_user_id FK
    varchar idempotency_key
  }

  STORE_LOCATIONS {
    uuid id PK
    uuid business_id FK
    uuid store_id FK "UK(store_id)"
    geography geog
    int delivery_radius_meters
  }

  SERVICE_AREAS {
    uuid id PK
    uuid business_id FK
    uuid store_id FK "composite FK(business_id, store_id)"
    varchar name
    geography area_polygon
    boolean is_active
  }

  CUSTOMER_ADDRESSES {
    uuid id PK
    uuid user_id FK
    varchar label
    char_6 pincode
    geography geog
    boolean is_default
  }

  DELIVERY_PARTNERS {
    uuid id PK
    uuid user_id FK "UK(user_id)"
    varchar vehicle_type
    enum status
    boolean is_verified
  }

  DELIVERY_TASKS {
    uuid id PK
    uuid business_id FK
    uuid store_id FK
    uuid merchant_order_id FK "composite FK(business_id, store_id, merchant_order_id)"
    uuid rider_id FK
    enum status
  }

  CARTS ||--o{ CART_ITEMS : "holds"
  PARENT_ORDERS ||--|{ MERCHANT_ORDERS : "splits_into"
  MERCHANT_ORDERS ||--|{ MERCHANT_ORDER_ITEMS : "itemizes"
  MERCHANT_ORDERS ||--o{ STOCK_RESERVATIONS : "reserves"
  PARENT_ORDERS ||--o{ PAYMENTS : "paid_by"
  PAYMENTS ||--|{ PAYMENT_ATTEMPTS : "attempts"
  PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : "allocates"
  MERCHANT_ORDERS ||--o{ PAYMENT_ALLOCATIONS : "receives"
  PAYMENTS ||--o{ REFUNDS : "refunds"
  PAYMENT_ALLOCATIONS ||--o{ REFUNDS : "scopes"
  MERCHANT_ORDERS ||--o{ DELIVERY_TASKS : "dispatches"
  DELIVERY_PARTNERS ||--o{ DELIVERY_TASKS : "delivers"
  CUSTOMER_ADDRESSES ||--o{ PARENT_ORDERS : "delivers_to"
```
