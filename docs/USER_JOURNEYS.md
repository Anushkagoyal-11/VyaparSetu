# VyaparSetu — Core User Journeys

> **Note**: Flows marked _(Confirmed)_ come directly from the Master Blueprint; timing/UX defaults marked _(Assumed)_ require product confirmation.

---

## Journey 1: Merchant Onboarding & Staff Setup (Release 1) — _Confirmed_

1. **Actor**: Store Owner.
2. Owner enters mobile number (`+91...`) -> requests OTP -> verifies OTP -> receives authenticated session.
3. Owner creates a **Business** (legal/trade name) and first **Store** (store name, address, PIN code, operating hours, unique slug).
4. System atomically creates `Business`, `Store`, and `MerchantMembership` (`role = OWNER`, `status = ACTIVE`) and writes an `AuditLog`.
5. Owner invites a `CASHIER` by phone number with explicit permissions (e.g., `pos:bill`, `khata:read`, `khata:record_credit`, **without** `khata:reverse_entry` or `staff:manage`).
6. **Boundary**: Cashier can only access resources belonging to that `merchant_id` and only actions permitted by their role.

---

## Journey 2: Inventory Stock-In & POS Checkout (Releases 2–3) — _Confirmed_

1. **Actors**: Inventory Clerk, Cashier, Walk-in Customer / Family Member.
2. Inventory Clerk adds `Aashirvaad Atta 5kg` (price in paise, e.g. `32500` = ₹325.00) and records `OPENING_STOCK` / `PURCHASE_IN` (`+20` units) -> creates `StockMovement` and updates `InventoryBalance` atomically.
3. Customer brings items to the POS counter.
4. Cashier scans/selects items, sets quantities, optionally attaches a linked Customer / Family Khata account, and submits `POST /api/v1/merchants/:merchantId/pos/sales` with an `Idempotency-Key`.
5. Backend transaction:
   - Verifies merchant membership & `pos:bill` permission.
   - Checks/locks `IdempotencyRecord`.
   - Validates prices & calculates totals in integer paise.
   - Deducts `InventoryBalance` and appends `SALE_OUT` `StockMovement` rows.
   - Creates `Sale` + `SaleItem` + `Invoice`.
   - If payment method includes `KHATA`, verifies `khata:record_credit` permission and appends a `DEBIT` entry to that merchant's `KhataAccount` for the family.
   - Writes `OutboxEvent` (`sale.completed`) for async receipt notification.

---

## Journey 3: Family Account & Digital Khata Partial Payment (Release 4) — _Confirmed_

1. **Actors**: Family Head, Designated Payer, Dependent Member, Merchant Owner.
2. Family Head creates a Family Account and adds members:
   - Spouse -> `DESIGNATED_PAYER` (`khata:view_ledger`, `khata:initiate_payment`, `order:place`).
   - Parent/Teen -> `DEPENDENT_MEMBER` (`order:place` _(Assumed: subject to merchant/family approval rules)_).
3. Dependent Member buys groceries worth ₹450 (`45000` paise) on Khata at _Sharma Kirana_.
4. Later, the Designated Payer opens the Family Khata view for _Sharma Kirana_ (isolated from _Gupta Dairy_ Khata) and sees purchase history and outstanding balance (e.g., ₹2,450.00).
5. Designated Payer makes a partial payment of ₹1,500.00 (`150000` paise) — either recorded by Cashier in-store (Release 4) or via verified gateway webhook (Release 6).
6. Backend locks the `KhataAccount`, appends a `CREDIT` entry (`150000` paise, new running balance `95000` paise), generates a receipt, and writes an `AuditLog`.
7. If Cashier accidentally entered ₹15,000 instead of ₹1,500, an authorized `OWNER`/`MANAGER` (`khata:reverse_entry`) posts a linked `REVERSAL` entry (`-1500000` / reversing `CREDIT`) plus the correct `CREDIT` entry — historical rows remain untouched.

---

## Journey 4: Public Storefront & Single-Store Order (Release 5) — _Confirmed_

1. **Actors**: Neighbourhood Customer, Merchant Manager.
2. Customer scans store QR code or visits `/s/sharma-kirana` (or searches nearby stores in Release 5/7).
3. Storefront displays live operating status, product availability, and prices.
4. Customer adds items to cart and places a single-store order (`POST /api/v1/orders`) with `Idempotency-Key`.
5. Backend creates **1 `ParentOrder`** and **1 `MerchantOrder`** (preserving multi-store schema compatibility from day one).
6. Merchant receives the order in the Store Dashboard, accepts/packs it, and marks it `READY_FOR_PICKUP` or dispatches delivery (Release 7).

---

## Journey 5: Neighbourhood Delivery Lifecycle (Releases 7–8) — _Confirmed_

1. **Actors**: Customer, Merchant, Delivery Partner (Rider).
2. Store coordinates & customer delivery address are checked against PostGIS `ServiceArea` polygons/radii before checkout.
3. Once `MerchantOrder` is ready, a `DeliveryTask` is created (`CREATED` -> `ASSIGNED` -> `ARRIVED_AT_PICKUP` -> `PICKED_UP` -> `OUT_FOR_DELIVERY` -> `DELIVERED`).
4. In Release 8, if a `ParentOrder` spans two nearby stores, the system creates separate `MerchantOrder`s and evaluates whether shared multi-pickup delivery improves SLA/cost before batching.

---

## Journey 6: Approval-Gated AI Assistant (Release 9) — _Confirmed Guardrail_

1. **Actor**: Merchant Owner.
2. Owner asks via voice/chat (Hindi/regional/English): _"Which atta packs are running low this week? Prepare a draft restock list."_
3. AI service reads **read-only** sales & inventory projections and proposes a draft Purchase Order / reorder recommendation.
4. **Guardrail**: AI cannot submit the PO, adjust stock, or post ledger entries; Owner must review and click **Confirm**, which invokes the deterministic `SuppliersService` with normal RBAC + audit logging.
