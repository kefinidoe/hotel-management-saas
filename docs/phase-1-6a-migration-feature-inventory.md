# Phase 1.6A — migration feature coverage inventory (Stage 1)
**Scope:** documentation-only inventory of the current working tree. No migration, database connection, secret inspection, or application/code change was performed in this stage. Adoption CLI remains disabled. This is not approval to adopt. The ordered SQL appendix is included to preserve every exact column, object, constraint and DML definition; it is a source transcription, not a catalog verification.

**Coverage labels:** COMPLETE = every relevant effect and PostgreSQL definition is verified by the feature model; PARTIAL = at least one relevant effect is probed but completeness/definitions are not; MISSING = no effect from that migration is represented; DATA-ONLY = DML without DDL; SCHEMA-INDISTINGUISHABLE = healthy schema may equal the previous state. No migration qualifies as COMPLETE here. Probes are observations of current source, not evidence of actual production state.

## Coverage matrix and ordered migration list

The names below are the complete chronological set. **Actual SQL effects** are summarized here; the exhaustive exact definitions, complete affected-object lists and source SHA-256 are in the migration-by-migration appendix. A probe called “presence” does not prove an object definition.

| # / migration | Actual SQL effects | Existing feature probes | Coverage | Missing verification |
|---|---|---|---|---|
| 1. `20260915161717_init` | Creates eleven legacy enums; 20 tables with columns, PKs, defaults, six unique indexes and many FKs. | `table_User`, `table_Guest`, `table_Room`, `table_ReservationRoom`, `table_Order`, `table_OrderItem`, `table_InventoryItem`, `column_User_role` | **PARTIAL** | Most tables, every column definition, keys, enums, all FK definitions and actions absent. |
| 2. `20260919202946_add_guest_archive` | Adds Guest.isArchived boolean not null default false. | `column_Guest_isArchived` | **PARTIAL** | Only column presence; type, nullability, default and relation kind are unchecked. |
| 3. `20260920051027_add_inventory_recipes_purchases_wastage` | Adds StockMovementType/WastageReason enums, InventoryItem cost/supplier columns and decimal alterations; creates Recipe, RecipeIngredient, StockMovement, Purchase, Wastage, unique indexes and FKs. | `table_Recipe`, `table_RecipeIngredient`, `table_Wastage` | **PARTIAL** | Other objects, changed types, column definitions, keys and FK actions not tested by probes. |
| 4. `20260927141709_add_inventory_item_active` | Adds InventoryItem.isActive boolean not null default true. | `column_InventoryItem_isActive` | **PARTIAL** | No type/default/nullability verification. |
| 5. `20260929182000_add_room_is_twin` | Adds Room.isTwin boolean not null default false; removed by #10. | `column_Room_isTwin` | **PARTIAL** | Presence only; no type/default/nullability; no standalone checkpoint. |
| 6. `20261001120000_add_wastage_accountability` | Adds Wastage accountableUserId/accountableName, index and user FK. | `column_Wastage_accountableUserId` | **PARTIAL** | Name, index and FK unverified; no type or FK action verification. |
| 7. `20261001140000_normalize_restaurant_menu_categories` | Normalizes MenuCategory/MenuItem rows using INSERT, UPDATE and DELETE; no DDL. | None | **DATA-ONLY** | Schema cannot establish that data transformation ran; data can change afterwards. |
| 8. `20261001160000_add_dashboard_query_indexes` | Creates six dashboard indexes on Reservation, Folio, FolioItem and MenuItem. | `index_Reservation_status_checkInDate` | **PARTIAL** | Five indexes and indexed columns/uniqueness/validity unverified; later #13 drops some. |
| 9. `20261001180000_add_room_active_status` | Adds Room.isActive boolean not null default true. | `column_Room_isActive` | **PARTIAL** | Only name exists; no definition. |
| 10. `20261002090000_remove_room_is_twin` | Drops Room.isTwin. | `column_Room_isTwin (absence)` | **PARTIAL** | Absence only as part of #11; no separate checkpoint; #5 effect removed. |
| 11. `20261002090100_add_half_board_meal_plan` | Adds HALF_BOARD to MealPlan enum. | `enum_MealPlan_HALF_BOARD` | **PARTIAL** | Only one label exists; full enum labels/order and unrelated foundation not proven. |
| 12. `20261002090200_add_half_board_tariffs` | Inserts Half Board RoomType tariff rows using ON CONFLICT DO NOTHING. | None | **DATA-ONLY** | Schema identical to #11; absent ledger cannot establish migration history; existing plan wrongly treats #12 pending. |
| 13. `20261008123000_multi_tenant_saas_init` | Creates five tenancy enums, Hotel and HotelMembership; inserts legacy hotel/memberships; migrates User roles; drops User.role and RoleName; adds/backfills/enforces hotelId across tenant tables; replaces indexes/FKs; redesigns Notification and AuditLog. | `table_Hotel`, `table_HotelMembership`, `column_User_platformRole`, `column_Room_hotelId`, `column_AuditLog_hotelId`, `fk_HotelMembership_hotel`, `column_User_role (absence)` | **PARTIAL** | Vast majority of columns, backfills, nullability, tenant keys, indexes, enum definitions, FK actions, data invariants and removals missing. |
| 14. `20261012063000_add_payment_idempotency_key` | Adds Payment.idempotencyKey and unique hotelId/idempotencyKey index. | `column_Payment_idempotencyKey` | **PARTIAL** | Unique index and column definition missing. |
| 15. `20261014020000_add_payment_request_fingerprint` | Adds nullable Payment.requestFingerprint text. | `column_Payment_requestFingerprint` | **PARTIAL** | Column type and nullability missing. |
| 16. `20261019000000_add_saas_subscription` | Creates SubscriptionStatus/BillingInterval enums and Subscription with defaults, PK, five indexes and hotel FK. | `table_Subscription` | **PARTIAL** | Enums, columns, defaults, keys, indexes and FK definition absent. |
| 17. `20261027100000_add_membership_department` | Adds nullable HotelMembership.department and backfills unambiguous staff departments. | `column_HotelMembership_department` | **PARTIAL** | Type/nullability and data backfill not verified. |
| 18. `20261029120000_add_pos_charge_to_room_idempotency` | Adds three nullable Order idempotency fields, unique composite index and idempotency-triple CHECK via DO block. | `column_Order_idempotencyOperation`, `column_Order_idempotencyKey`, `column_Order_requestFingerprint`, `index_Order_charge_to_room_key` | **PARTIAL** | Column definitions, unique index definition/predicate/validity and CHECK expression/validation missing. |
| 19. `20261029130000_add_tenant_composite_join_fks` | Adds/backfills tenant IDs to ReservationRoom, Recipe, RecipeIngredient and OrderItem; enforces NOT NULL; replaces single-key FKs with composite tenant FKs; creates supporting indexes; preflights cross-tenant data. | `column_ReservationRoom_hotelId`, `column_Recipe_hotelId`, `column_RecipeIngredient_hotelId`, `column_OrderItem_hotelId`, `fk_ReservationRoom_reservation`, `fk_ReservationRoom_room`, `fk_Recipe_menuItem`, `fk_RecipeIngredient_recipe`, `fk_RecipeIngredient_inventoryItem`, `fk_OrderItem_order`, `fk_OrderItem_menuItem` | **PARTIAL** | Name-only FK probes: relation, columns, referenced target, update/delete actions, validity and indexes/nullability not verified; see SQL for all guard blocks. |
| 20. `20261031120000_add_pricing_engine` | Creates eight pricing enums and pricing configuration/history tables, indexes, composite FKs, and CHECKs; adds supporting pricing objects. | `table_HotelPricingSettings`, `table_OccupancyType`, `table_MealPlanConfig`, `table_ReservationPriceSnapshot`, `column_ReservationPriceSnapshot_grandTotal` | **PARTIAL** | Most tables, columns, all type definitions, constraints/index definitions, FKs and checks absent. |
| 21. `20261031160000_price_version_history` | Adds snapshot version and positive CHECK; replaces snapshot indexes; adds price-change version columns; changes retention FKs; creates immutable trigger/function. | `column_ReservationPriceSnapshot_version`, `column_ReservationPriceChange_newVersion`, `index_ReservationPriceSnapshot_reservationId_version`, `restrict_ReservationPriceSnapshot_reservation`, `restrict_ReservationPriceChange_reservation`, `trigger_ReservationPriceSnapshot_immutable` | **PARTIAL** | Check and full version columns missing; index definition absent; FK checks name/delete only without schema/table/columns/update action/validation; trigger checks name only, not enabled/function/timing. |
| 22. `20261101120000_add_reservation_extension_history` | Creates ReservationExtension table, four checks, indexes and hotel/reservation/approver FKs. | `table_ReservationExtension`, `column_ReservationExtension_additionalNights`, `index_ReservationExtension_previousCheckOut`, `restrict_ReservationExtension_reservation` | **PARTIAL** | Most columns/PKs/checks/indexes/FKs absent; FK probe lacks namespace/relation/columns/update/validation. |
| 23. `20261104120000_inventory_request_ledger` | Creates InventoryRequest including fields, PK, unique hotel-operation-requestKey index, hotel FK; adds InventoryItem.stockVersion. | `table_InventoryRequest`, `column_InventoryItem_stockVersion`, `column_InventoryRequest_fingerprint`, `column_InventoryRequest_response`, `column_InventoryRequest_statusCode`, `index_InventoryRequest_key`, `fk_InventoryRequest_hotel` | **PARTIAL** | Column definitions/defaults, remaining columns/PK, index uniqueness/columns and FK actions missing. |
| 24. `20261107120000_auth_rate_limit` | Creates AuthRateLimitBucket(key TEXT PK, attempts INTEGER NOT NULL DEFAULT 0, expiresAt TIMESTAMPTZ(3) NOT NULL); creates expiresAt index. | None | **MISSING** | No table, PK, column/type/default/index probes; #23 checkpoint accepts this state. |
| 25. `20261108120000_universal_meal_pricing` | Creates MealPlanCode enum; adds RoomType maxAdults/maxChildren/extraAdultFee with defaults and backfill; creates HotelMealPricing with PK, FK CASCADE/CASCADE, nonnegative CHECK and unique hotel/mealPlan index. | None | **MISSING** | Every enum label/order, column precision/nullability/default, PK, FK actions, CHECK definition/validation and unique index definition missing. |
| 26. `20261109120000_modular_pricing_opt_in` | Adds Hotel.useModularPricing BOOLEAN NOT NULL DEFAULT false. | None | **MISSING** | Column and full definition missing. |
| 27. `20261110120000_modular_pricing_snapshot` | Adds MODULAR_PRICING to PricingModel enum. | None | **MISSING** | Enum namespace, full label set/order and value absent. |
| 28. `20261111120000_hotel_branding_logo_url` | Adds Hotel.logoUrl nullable TEXT; copies existing logo data. | None | **MISSING** | Column definition and backfill behavior missing. |
| 29. `20261112120000_custom_rate_rules` | Adds Hotel.useCustomRateRules; creates MealPlanRate and OccupancyRateRule tables, PKs, hotel FKs CASCADE/CASCADE, validated pricing CHECKs, unique/ordinary indexes; adds CUSTOM_RATE_RULES enum. | None | **MISSING** | Flag, all columns/defaults/types, enum labels, keys, indexed columns/validity, FK actions, exact validated CHECKs missing. |
| 30. `20261113120000_unique_manual_subscription_payment_reference` | Creates AuditLog_manual_payment_reference_unique partial expression unique index using UPPER(BTRIM(metadata referenceCode)), filtered by action/entity/non-null. | None | **MISSING** | Uniqueness, exact expression/predicate, target table/schema and validity missing. |
| 31. `20261114120000_repair_pricing_check_constraints` | Repairs/verifies four canonical pricing CHECKs, refusing invalid/mismatched definitions; no-op when all already correct after #25/#29. | None | **SCHEMA-INDISTINGUISHABLE** | No probe for four validated canonical definitions; clean #30 and #31 indistinguishable by schema; damaged pre-repair state differs. |
| 32. `20261115120000_append_only_audit_log` | Validates original AuditLog FKs; replaces them with RESTRICT/RESTRICT, creates public reject_audit_log_mutation() and mutation/truncate triggers in atomic DO. | None | **MISSING** | FK definitions/actions/validation, function signature/body, trigger table/timing/events/enabled state missing. |
| 33. `20261116120000_payment_reference_reversals` | Adds Payment normalizedReference/reversalOfId/reversalReason; backfills unique references; creates partial normalized reference unique index and reversal unique index, composite RESTRICT/RESTRICT FK, normalization function and trigger. | None | **MISSING** | Column definitions, backfill invariants, index definitions/validity, FK columns/actions, function body and enabled trigger semantics missing. |

## Current checkpoint definitions (complete)

Requirements and forbids below are the exact lists in `CHECKPOINTS`, not verified complete schemas. Match is conjunction of required true and forbidden false; `evaluateCheckpoints` returns every match, and the planner rejects zero or multiple matches.

- **`empty`** — through `empty`; require: none; forbid: `public_application_relations`, `table_User`, `table_Hotel`, `table_ReservationRoom`.
- **`legacy_single_hotel_through_11`** — through `20261002090100_add_half_board_meal_plan`; require: `table_User`, `table_Guest`, `table_ReservationRoom`, `table_RecipeIngredient`, `table_Wastage`, `column_User_role`, `column_Guest_isArchived`, `column_InventoryItem_isActive`, `column_Room_isActive`, `column_Wastage_accountableUserId`, `enum_MealPlan_HALF_BOARD`; forbid: `table_Hotel`, `column_Room_isTwin`.
- **`saas_through_081`** — through `20261008123000_multi_tenant_saas_init`; require: `table_User`, `table_Guest`, `table_Room`, `table_ReservationRoom`, `table_Hotel`, `table_HotelMembership`, `column_User_platformRole`, `column_Room_hotelId`, `column_AuditLog_hotelId`, `fk_HotelMembership_hotel`; forbid: `column_User_role`, `table_Subscription`, `column_HotelMembership_department`, `column_Payment_idempotencyKey`, `column_ReservationRoom_hotelId`.
- **`saas_through_14`** — through `20261012063000_add_payment_idempotency_key`; require: `table_Hotel`, `table_HotelMembership`, `column_Payment_idempotencyKey`; forbid: `column_Payment_requestFingerprint`, `table_Subscription`, `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_ReservationRoom_hotelId`.
- **`saas_through_15`** — through `20261014020000_add_payment_request_fingerprint`; require: `table_Hotel`, `table_HotelMembership`, `column_Payment_idempotencyKey`, `column_Payment_requestFingerprint`; forbid: `table_Subscription`, `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_ReservationRoom_hotelId`.
- **`saas_through_16`** — through `20261019000000_add_saas_subscription`; require: `table_Hotel`, `table_HotelMembership`, `table_Subscription`, `column_Payment_idempotencyKey`, `column_Payment_requestFingerprint`; forbid: `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_ReservationRoom_hotelId`.
- **`saas_through_17`** — through `20261027100000_add_membership_department`; require: `table_Hotel`, `table_HotelMembership`, `table_Subscription`, `column_HotelMembership_department`, `column_Payment_idempotencyKey`, `column_Payment_requestFingerprint`; forbid: `column_Order_idempotencyOperation`, `column_ReservationRoom_hotelId`.
- **`saas_through_18`** — through `20261029120000_add_pos_charge_to_room_idempotency`; require: `table_Hotel`, `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_Order_idempotencyKey`, `column_Order_requestFingerprint`, `index_Order_charge_to_room_key`; forbid: `column_ReservationRoom_hotelId`.
- **`saas_through_19`** — through `20261029130000_add_tenant_composite_join_fks`; require: `table_Hotel`, `table_Subscription`, `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_Payment_requestFingerprint`, `column_ReservationRoom_hotelId`, `column_Recipe_hotelId`, `column_RecipeIngredient_hotelId`, `column_OrderItem_hotelId`, `fk_ReservationRoom_reservation`, `fk_ReservationRoom_room`, `fk_Recipe_menuItem`, `fk_RecipeIngredient_recipe`, `fk_RecipeIngredient_inventoryItem`, `fk_OrderItem_order`, `fk_OrderItem_menuItem`; forbid: `table_HotelPricingSettings`, `table_ReservationPriceSnapshot`.
- **`saas_through_20`** — through `20261031120000_add_pricing_engine`; require: `table_Hotel`, `table_Subscription`, `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_Payment_requestFingerprint`, `column_ReservationRoom_hotelId`, `column_Recipe_hotelId`, `column_RecipeIngredient_hotelId`, `column_OrderItem_hotelId`, `fk_ReservationRoom_reservation`, `fk_ReservationRoom_room`, `fk_Recipe_menuItem`, `fk_RecipeIngredient_recipe`, `fk_RecipeIngredient_inventoryItem`, `fk_OrderItem_order`, `fk_OrderItem_menuItem`, `table_HotelPricingSettings`, `table_OccupancyType`, `table_MealPlanConfig`, `table_ReservationPriceSnapshot`, `column_ReservationPriceSnapshot_grandTotal`; forbid: `column_ReservationPriceSnapshot_version`, `column_ReservationPriceChange_newVersion`, `trigger_ReservationPriceSnapshot_immutable`.
- **`saas_through_21`** — through `20261031160000_price_version_history`; require: `table_Hotel`, `table_Subscription`, `column_HotelMembership_department`, `column_Payment_requestFingerprint`, `table_HotelPricingSettings`, `table_ReservationPriceSnapshot`, `column_ReservationPriceSnapshot_version`, `column_ReservationPriceChange_newVersion`, `index_ReservationPriceSnapshot_reservationId_version`, `restrict_ReservationPriceSnapshot_reservation`, `restrict_ReservationPriceChange_reservation`, `trigger_ReservationPriceSnapshot_immutable`; forbid: `table_ReservationExtension`, `index_ReservationExtension_previousCheckOut`, `restrict_ReservationExtension_reservation`.
- **`saas_through_22`** — through `20261101120000_add_reservation_extension_history`; require: `table_Hotel`, `table_Subscription`, `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_Payment_requestFingerprint`, `column_ReservationRoom_hotelId`, `column_Recipe_hotelId`, `column_RecipeIngredient_hotelId`, `column_OrderItem_hotelId`, `fk_ReservationRoom_reservation`, `fk_ReservationRoom_room`, `fk_Recipe_menuItem`, `fk_RecipeIngredient_recipe`, `fk_RecipeIngredient_inventoryItem`, `fk_OrderItem_order`, `fk_OrderItem_menuItem`, `table_HotelPricingSettings`, `table_OccupancyType`, `table_MealPlanConfig`, `table_ReservationPriceSnapshot`, `column_ReservationPriceSnapshot_grandTotal`, `column_ReservationPriceSnapshot_version`, `column_ReservationPriceChange_newVersion`, `index_ReservationPriceSnapshot_reservationId_version`, `restrict_ReservationPriceSnapshot_reservation`, `restrict_ReservationPriceChange_reservation`, `trigger_ReservationPriceSnapshot_immutable`, `table_ReservationExtension`, `column_ReservationExtension_additionalNights`, `index_ReservationExtension_previousCheckOut`, `restrict_ReservationExtension_reservation`; forbid: `table_InventoryRequest`, `column_InventoryItem_stockVersion`.
- **`saas_current`** — through `20261104120000_inventory_request_ledger`; require: `table_Hotel`, `table_Subscription`, `column_HotelMembership_department`, `column_Order_idempotencyOperation`, `column_Payment_requestFingerprint`, `column_ReservationRoom_hotelId`, `column_Recipe_hotelId`, `column_RecipeIngredient_hotelId`, `column_OrderItem_hotelId`, `fk_ReservationRoom_reservation`, `fk_ReservationRoom_room`, `fk_Recipe_menuItem`, `fk_RecipeIngredient_recipe`, `fk_RecipeIngredient_inventoryItem`, `fk_OrderItem_order`, `fk_OrderItem_menuItem`, `table_HotelPricingSettings`, `table_OccupancyType`, `table_MealPlanConfig`, `table_ReservationPriceSnapshot`, `column_ReservationPriceSnapshot_grandTotal`, `column_ReservationPriceSnapshot_version`, `column_ReservationPriceChange_newVersion`, `index_ReservationPriceSnapshot_reservationId_version`, `restrict_ReservationPriceSnapshot_reservation`, `restrict_ReservationPriceChange_reservation`, `trigger_ReservationPriceSnapshot_immutable`, `table_ReservationExtension`, `column_ReservationExtension_additionalNights`, `index_ReservationExtension_previousCheckOut`, `restrict_ReservationExtension_reservation`, `table_InventoryRequest`, `column_InventoryItem_stockVersion`, `column_InventoryRequest_fingerprint`, `column_InventoryRequest_response`, `column_InventoryRequest_statusCode`, `index_InventoryRequest_key`, `fk_InventoryRequest_hotel`; forbid: none.

## Every feature and its SQL / verification gap

Every feature is listed below. Mapping is to the migration which introduces the observed object (or the generic empty-database test). `public_application_relations` is a safety heuristic, not a migration effect. Even where tests iterate a feature, synthetic boolean-vector tests do not establish its SQL definition against PostgreSQL. The PGlite baseline transaction test exercises a real subset but does not independently mutate every feature. Thus **no feature has a complete, isolated positive and negative PostgreSQL catalog-definition verification test**. The string `MATCHED-NAME` below means a feature name occurs in an existing test, not that its catalog semantics are fully tested.

| Feature | Migration effect | Used in a checkpoint? | Exact name appears in test? | Actual catalog predicate |
|---|---|---|---|---|
| `public_application_relations` | generic | Yes | MATCHED-NAME | `EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f') AND c.relname <> '_prisma_migrations')` |
| `table_User` | 1 | Yes | No | `to_regclass('public."User"') IS NOT NULL` |
| `table_Guest` | 1 | Yes | No | `to_regclass('public."Guest"') IS NOT NULL` |
| `table_Room` | 1 | Yes | No | `to_regclass('public."Room"') IS NOT NULL` |
| `table_ReservationRoom` | 1 | Yes | No | `to_regclass('public."ReservationRoom"') IS NOT NULL` |
| `table_Order` | 1 | **No** | No | `to_regclass('public."Order"') IS NOT NULL` |
| `table_OrderItem` | 1 | **No** | No | `to_regclass('public."OrderItem"') IS NOT NULL` |
| `table_Recipe` | 3 | **No** | No | `to_regclass('public."Recipe"') IS NOT NULL` |
| `table_RecipeIngredient` | 3 | Yes | No | `to_regclass('public."RecipeIngredient"') IS NOT NULL` |
| `table_InventoryItem` | 1 | **No** | No | `to_regclass('public."InventoryItem"') IS NOT NULL` |
| `table_Wastage` | 3 | Yes | No | `to_regclass('public."Wastage"') IS NOT NULL` |
| `column_User_role` | 1 (removed #13) | Yes | MATCHED-NAME | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'User' AND column_name = 'role')` |
| `column_Guest_isArchived` | 2 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Guest' AND column_name = 'isArchived')` |
| `column_InventoryItem_isActive` | 4 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'InventoryItem' AND column_name = 'isActive')` |
| `column_Room_isActive` | 9 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Room' AND column_name = 'isActive')` |
| `column_Room_isTwin` | 5 (removed #10) | Yes | MATCHED-NAME | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Room' AND column_name = 'isTwin')` |
| `column_Wastage_accountableUserId` | 6 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Wastage' AND column_name = 'accountableUserId')` |
| `index_Reservation_status_checkInDate` | 8 (removed #13) | **No** | MATCHED-NAME | `EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'Reservation_status_checkInDate_idx')` |
| `enum_MealPlan_HALF_BOARD` | 11 | Yes | No | `EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typname = 'MealPlan' AND e.enumlabel = 'HALF_BOARD')` |
| `table_Hotel` | 13 | Yes | No | `to_regclass('public."Hotel"') IS NOT NULL` |
| `table_HotelMembership` | 13 | Yes | No | `to_regclass('public."HotelMembership"') IS NOT NULL` |
| `table_Subscription` | 16 | Yes | MATCHED-NAME | `to_regclass('public."Subscription"') IS NOT NULL` |
| `column_HotelMembership_department` | 17 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'HotelMembership' AND column_name = 'department')` |
| `column_User_platformRole` | 13 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'User' AND column_name = 'platformRole')` |
| `column_Room_hotelId` | 13 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Room' AND column_name = 'hotelId')` |
| `column_AuditLog_hotelId` | 13 | Yes | MATCHED-NAME | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'AuditLog' AND column_name = 'hotelId')` |
| `fk_HotelMembership_hotel` | 13 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'HotelMembership_hotelId_fkey')` |
| `column_Payment_idempotencyKey` | 14 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Payment' AND column_name = 'idempotencyKey')` |
| `column_Payment_requestFingerprint` | 15 | Yes | MATCHED-NAME | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Payment' AND column_name = 'requestFingerprint')` |
| `column_Order_idempotencyOperation` | 18 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Order' AND column_name = 'idempotencyOperation')` |
| `column_Order_idempotencyKey` | 18 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Order' AND column_name = 'idempotencyKey')` |
| `column_Order_requestFingerprint` | 18 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Order' AND column_name = 'requestFingerprint')` |
| `index_Order_charge_to_room_key` | 18 | Yes | No | `EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'Order_hotelId_idempotencyOperation_idempotencyKey_key')` |
| `column_ReservationRoom_hotelId` | 19 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ReservationRoom' AND column_name = 'hotelId')` |
| `column_Recipe_hotelId` | 19 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'Recipe' AND column_name = 'hotelId')` |
| `column_RecipeIngredient_hotelId` | 19 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'RecipeIngredient' AND column_name = 'hotelId')` |
| `column_OrderItem_hotelId` | 19 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'OrderItem' AND column_name = 'hotelId')` |
| `fk_ReservationRoom_reservation` | 19 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'ReservationRoom_reservationId_hotelId_fkey')` |
| `fk_ReservationRoom_room` | 19 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'ReservationRoom_roomId_hotelId_fkey')` |
| `fk_Recipe_menuItem` | 19 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'Recipe_menuItemId_hotelId_fkey')` |
| `fk_RecipeIngredient_recipe` | 19 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'RecipeIngredient_recipeId_hotelId_fkey')` |
| `fk_RecipeIngredient_inventoryItem` | 19 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'RecipeIngredient_inventoryItemId_hotelId_fkey')` |
| `fk_OrderItem_order` | 19 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'OrderItem_orderId_hotelId_fkey')` |
| `table_HotelPricingSettings` | 20 | Yes | No | `to_regclass('public."HotelPricingSettings"') IS NOT NULL` |
| `table_OccupancyType` | 20 | Yes | No | `to_regclass('public."OccupancyType"') IS NOT NULL` |
| `table_MealPlanConfig` | 20 | Yes | No | `to_regclass('public."MealPlanConfig"') IS NOT NULL` |
| `table_ReservationPriceSnapshot` | 20 | Yes | No | `to_regclass('public."ReservationPriceSnapshot"') IS NOT NULL` |
| `column_ReservationPriceSnapshot_grandTotal` | 20 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ReservationPriceSnapshot' AND column_name = 'grandTotal')` |
| `fk_OrderItem_menuItem` | 19 | Yes | MATCHED-NAME | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'OrderItem_menuItemId_hotelId_fkey')` |
| `column_ReservationPriceSnapshot_version` | 21 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ReservationPriceSnapshot' AND column_name = 'version')` |
| `column_ReservationPriceChange_newVersion` | 21 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ReservationPriceChange' AND column_name = 'newVersion')` |
| `index_ReservationPriceSnapshot_reservationId_version` | 21 | Yes | No | `EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'ReservationPriceSnapshot_reservationId_version_key')` |
| `restrict_ReservationPriceSnapshot_reservation` | 21 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ReservationPriceSnapshot_reservationId_hotelId_fkey' AND confdeltype = 'r')` |
| `restrict_ReservationPriceChange_reservation` | 21 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ReservationPriceChange_reservationId_hotelId_fkey' AND confdeltype = 'r')` |
| `trigger_ReservationPriceSnapshot_immutable` | 21 | Yes | No | `EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'ReservationPriceSnapshot_immutable' AND NOT tgisinternal)` |
| `table_InventoryRequest` | 23 | Yes | No | `to_regclass('public."InventoryRequest"') IS NOT NULL` |
| `column_InventoryItem_stockVersion` | 23 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'InventoryItem' AND column_name = 'stockVersion')` |
| `column_InventoryRequest_fingerprint` | 23 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'InventoryRequest' AND column_name = 'fingerprint')` |
| `column_InventoryRequest_response` | 23 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'InventoryRequest' AND column_name = 'response')` |
| `column_InventoryRequest_statusCode` | 23 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'InventoryRequest' AND column_name = 'statusCode')` |
| `index_InventoryRequest_key` | 23 | Yes | No | `EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'InventoryRequest_hotelId_operation_requestKey_key')` |
| `fk_InventoryRequest_hotel` | 23 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conname = 'InventoryRequest_hotelId_fkey')` |
| `table_ReservationExtension` | 22 | Yes | No | `to_regclass('public."ReservationExtension"') IS NOT NULL` |
| `column_ReservationExtension_additionalNights` | 22 | Yes | No | `EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ReservationExtension' AND column_name = 'additionalNights')` |
| `index_ReservationExtension_previousCheckOut` | 22 | Yes | No | `EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'ReservationExtension_reservationId_previousCheckOut_key')` |
| `restrict_ReservationExtension_reservation` | 22 | Yes | No | `EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ReservationExtension_reservationId_hotelId_fkey' AND confdeltype = 'r')` |

**Unmapped / unused / no isolated definition verification:** `public_application_relations` is intentionally generic and has no single migration effect. Features marked “not mapped” above are unverified mappings, not a claim that the object does not exist. Features marked “No” under checkpoint use do not affect classification. All rows lack isolated catalog-definition coverage, even rows with a name mention; general migration behavior tests do not prove the checkpoint predicates.

## Incorrect-classification and adoption defects

1. `saas_current` (#23) has 38 required booleans and no forbids. Migrations #24–#33 produce no changes to the feature vector, so #23 matches every healthy later state and the tested damaged variants. Ledgerless plans incorrectly mark already-applied later migrations pending; complete later ledger records produce disagreement and block.
2. #12 is schema-indistinguishable from #11; its effects are data-only and mutable. Without trustworthy ledger evidence the planner cannot know whether it ran. Current logic silently treats it as pending. #7 is also data-only. #31 is a no-op on fresh schemas when its four checks already match, so #30/#31 need history evidence; #31 can change a damaged earlier database.
3. Empty considers public relations but not every possible application type, function, trigger, schema or other object; `to_regclass` tests name not relation kind. A nonempty schema without listed relation kinds can be misclassified.
4. Most checkpoint requirements are non-cumulative; e.g. SaaS #14–#18 do not require the complete #1–#13 foundation, User.role absence or every prerequisite. Forbids are sparse, so partial future migrations can match an earlier checkpoint. There are no checkpoints for #1–#10, or #24–#33.
5. Index probes verify only an index name in public, not table, columns, uniqueness, predicate, expression, opclass, readiness or validity. Name-only constraint probes do not establish referenced relation, columns, actions or validation; three `restrict_...` probes and the trigger probe do not constrain namespace/target. Column predicates do not verify type, nullability, default or generated state; enum probe checks one label only.
6. #13 can match partial tenancy conversions retaining unobserved old objects, missing unrelated required columns/FKs/indexes, or malformed definitions. #18 CHECK is absent; #19 relation/FK/index definitions are absent; #20–#23 ignore many required objects and definitions. Wrong object definitions can satisfy name-only probes.
7. The feature snapshot/ledger table lock does not prevent privileged or non-cooperating DDL after recheck; prior local PG17 test dropped Guest.isArchived while baseline wrote 11 rows. Empty and pending paths require separate analysis. Advisory locks coordinate only participants, and relation locks cannot forbid all new-object creation or privileged action.
8. Current rollback/retry handling is partial: unfinished, duplicate successes, checksum mismatch, unknown rows and some rollback histories are tested, but #12 ledger ambiguity, multiple combinations, mixed partial states and every chronology edge case lack end-to-end proof. #12 and #31 cannot safely be inferred from schema.
9. `target-check` imports the same planner and can report misleading checkpoint evidence. Adoption CLI is stopped, but raw SQL/Prisma and other scripts are not covered by that CLI stop. Historical rehearsal ladder is stale and not verification of 33 migrations.

## Existing evidence and missing tests

- `__tests__/schema/migration-adoption.test.ts`: synthetic feature maps and planner cases, manifest, checksums, line endings and selected rollback checks. These do not mutate the actual PostgreSQL catalogs for each predicate; an existing test expects #12 to remain pending.
- `adoption-transaction.test.ts`: PGlite ledger and tracked-feature changes before baseline and successful #11 baseline; does not cover DDL after guard. `adoption-safety-stop.test.ts`: CLI refusal before database client.
- `migrations.test.ts`: PGlite full chain, selected model/index and uniqueness checks, #18 business constraints, #19 cross-tenant refusal/backfill. `multi-tenant-schema.test.ts` and `cross-tenant-integrity.test.ts` test selected tenant behavior. These do not certify the checkpoint model.
- `pricing-check-repair.test.ts`: #31 healthy rerun, missing check restoration, invalid data, mismatched and unvalidated checks in PGlite. `audit-append-only.test.ts`: #32 append-only behavior and failure paths in PGlite. Branding and modular tests cover selected data/default behavior. None is a complete per-state PostgreSQL 17 checkpoint/damaged-object suite.
- Previous disposable PostgreSQL 17.12 investigation used `buildFeatureQuery`, `evaluateCheckpoints` and `buildAdoptionPlan` after each #0–#33; it observed #24–#33 matching #23, and tested one damaged object at each #24–#33. This is prior local evidence, not a new run or production evidence.
- Missing: all positive/negative definition probes for each feature, whole-object effect-to-probe completeness, real-PG17 per-prefix/damage/adoption/ledger cases, and full concurrency protocol cases.

## Stage 2 proposal — design, not implemented

1. Define a versioned migration/effect registry pinned to reviewed SQL bytes: each effect has source path and statement/line, operation, object identity, expected before/after catalog semantics, lifecycle (created/altered/removed), probe, verification tests, and explicit justification for data-only/transient effects. Independently compare the registry against parsed migration SQL and reviewed manifest; dynamic DO/EXECUTE blocks and data changes require manual review and explicit exceptions, never silent parser acceptance.
2. Probe schema-qualified relation kinds; attribute type/typmod/collation/null/default/generated identity; enums and ordering; primary/unique/index columns, expressions, predicate, validity/readiness; constraints with table/reference columns, match type, update/delete actions, deferrability and validation and canonical check definitions; functions by signature/language/body/security; triggers by table/events/timing/enabled/function. Compare PostgreSQL-normalized semantics and preserve intended CASCADE. Exclude only documented platform-managed objects. Fail closed for partial, unknown, mixed and contradictory states.
3. Use a sequence of cumulative expected effects and explicit later-effect exclusion, not first/latest matching. Produce explicit ambiguous sets if several migration prefixes share a schema. Only reliable, contiguous, checksum-verified successful ledger evidence may distinguish schema-identical histories; otherwise return ambiguity and do not generate baseline or pending commands. #12 needs a reviewed, auditable evidence-backed operator decision, not a schema guess; #31 requires verified four checks plus ledger evidence when those checks already existed. Define how a manual evidence decision is recorded without falsifying the Prisma ledger.
4. Establish mandatory maintenance and privilege preconditions. A separate restricted adoption principal must only write the ledger and read catalogs; schema owners/migration roles participate in one shared transaction advisory-lock protocol. Lock applicable relations to block ordinary changes; acquire an independently verified maintenance/exclusive-DDL control for new objects and non-cooperating sessions; revalidate the complete schema and ledger inside the same transaction immediately before writes. PostgreSQL superusers can bypass controls: operationally prohibit privileged non-cooperating DDL during the window, or refuse. Guard empty, baseline and pending paths consistently. Do not enable the CLI before end-to-end proof.
5. Test generated catalog expectations on real disposable PostgreSQL 17 for every prefix and SQL effect, while accounting for legitimate equivalences and version differences. Use a separate isolated PGlite suite as supplementary evidence, not a substitute for PostgreSQL or the pinned native engine.

## Proposed regression matrix

| Dimension | Required cases |
|---|---|
| Healthy prefixes | Empty and each of the 33 migrations with exact effect expectations and unique/ambiguous schema classification; no already-applied migration reported pending. |
| Ledger | Absent, complete contiguous, missing, duplicate successes, checksum mismatch, unknown, unfinished, rollback-only, rollback-then-success, success-then-rollback, contradictory timestamps; #11/#12/#13 and #30/#31 explicit. |
| Damaged schema | Individually remove/change every relevant table, column type/null/default, enum value/order, PK/unique/index columns/predicate/validity, CHECK expression/validation, FK target/actions, function body/signature, trigger events/target/enabled state; require refusal, not fallback. |
| Partial/mixed | Stop each guarded DO/DDL step, introduce later objects early, remove prerequisite with later objects present, unexpected public objects, wrong namespace, lookalike names; classify as unknown/ambiguous. |
| Concurrency | Two independent PostgreSQL sessions: existing column, index create/drop, constraint, trigger/function, new table, concurrent migration, cooperative shared-lock wait and non-cooperative DDL; require zero baseline writes on violation. Test empty, legacy, SaaS and pending paths. |
| Migration #31 | Healthy replay; missing each of four checks; invalid data; wrong definitions; NOT VALID checks; rollback and unchanged rows; distinguish ledger histories when schema is identical. |
| Tooling | Manifest hashes, LF, exact pinned Prisma 5.17.0 native engine, actual PG17 rehearsal, supported roles/permissions and maintenance window; no remote databases. |

## Evidence inspected, missing evidence and unresolved questions

**Inspected:** all 33 current `prisma/migrations/*/migration.sql` files in chronological order, current `scripts/migration-ledger.mjs` feature predicates/checkpoints/planner, `scripts/migrate-adopt.mjs` stop and baseline path, schema/adoption tests listed above, and the prior local-PG17 probe results documented in this conversation. Exact SQL transcriptions follow, each with path and SHA-256.

**Missing:** a comprehensive independent object-by-object verification of catalog predicates on PostgreSQL 17; exhaustive concurrency regression; a verified pinned Prisma 5.17.0 native engine; current real database evidence. No remote system was queried. This inventory does not certify deployment or migration safety.

**Unresolved:** the authorized evidence and audit record for ambiguous data-only histories; permitted legitimate catalog drift and PostgreSQL version normalization; enforceable no-DDL maintenance/role controls for all supported operations; coverage accounting for dynamic SQL; and how to represent schema-identical #30/#31 safely without guessing.

## Exact migration effect source appendix

Each complete SQL file is reproduced verbatim below so every object, field, enum label, constraint, default, action, function, trigger, data change and conditional statement remains inspectable. SHA-256 is for the file bytes at inventory time; the repository migration file is authoritative. This appendix is a transcription, not proof that the resulting catalog matches the intent.

### 1. `20260915161717_init`

Source: `prisma/migrations/20260915161717_init/migration.sql` · SHA-256: `286afd77a3e2fb51e4a862c5d44a94687a86e937382e240b2e5b2c44e28a78fd`

```sql
-- CreateEnum
CREATE TYPE "RoleName" AS ENUM ('ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPER', 'WAITER', 'CASHIER', 'ACCOUNTANT', 'TECHNICIAN');

-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'OCCUPIED', 'DIRTY', 'CLEANING', 'READY', 'MAINTENANCE', 'OUT_OF_ORDER');

-- CreateEnum
CREATE TYPE "MealPlan" AS ENUM ('BED_ONLY', 'BED_AND_BREAKFAST');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('WALK_IN', 'PHONE', 'WEBSITE', 'OTA', 'CORPORATE', 'OTHER');

-- CreateEnum
CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE', 'RESTAURANT', 'LAUNDRY', 'OTHER_SERVICE', 'DISCOUNT', 'TAX');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "HousekeepingStatus" AS ENUM ('NEEDS_CLEANING', 'IN_PROGRESS', 'READY_FOR_INSPECTION', 'READY');

-- CreateEnum
CREATE TYPE "MaintenanceStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_PARTS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('OPEN', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "passwordHash" TEXT NOT NULL,
    "role" "RoleName" NOT NULL,
    "department" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoomType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "baseRate" DECIMAL(10,2) NOT NULL,
    "capacity" INTEGER NOT NULL DEFAULT 2,
    "mealPlan" "MealPlan",
    "amenities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "floor" TEXT,
    "roomTypeId" TEXT NOT NULL,
    "status" "RoomStatus" NOT NULL DEFAULT 'AVAILABLE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Guest" (
    "id" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "idNumber" TEXT,
    "nationality" TEXT,
    "vehicleRegistration" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "checkInDate" TIMESTAMP(3) NOT NULL,
    "checkOutDate" TIMESTAMP(3) NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
    "source" "BookingSource" NOT NULL DEFAULT 'WALK_IN',
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "paymentMode" TEXT,
    "discount" DECIMAL(10,2),
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReservationRoom" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "rate" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "ReservationRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Folio" (
    "id" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "reservationId" TEXT,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Folio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FolioItem" (
    "id" TEXT NOT NULL,
    "folioId" TEXT NOT NULL,
    "type" "FolioItemType" NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FolioItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentMethod" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "folioId" TEXT NOT NULL,
    "paymentMethodId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "reference" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'COMPLETED',
    "cashierId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HousekeepingTask" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "status" "HousekeepingStatus" NOT NULL DEFAULT 'NEEDS_CLEANING',
    "assigneeId" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HousekeepingTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MaintenanceTicket" (
    "id" TEXT NOT NULL,
    "roomId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "status" "MaintenanceStatus" NOT NULL DEFAULT 'OPEN',
    "assigneeId" TEXT,
    "cost" DECIMAL(10,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MaintenanceTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "MenuCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuItem" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PAID',
    "paymentMethodId" TEXT,
    "folioId" TEXT,
    "total" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "menuItemId" TEXT,
    "name" TEXT NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "total" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryItem" (
    "id" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "currentStock" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "reorderLevel" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "supplier" TEXT,
    "reference" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'APPROVED',
    "requestedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT,
    "entityId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Room_number_key" ON "Room"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_code_key" ON "Reservation"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ReservationRoom_reservationId_roomId_key" ON "ReservationRoom"("reservationId", "roomId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethod_name_key" ON "PaymentMethod"("name");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItem_sku_key" ON "InventoryItem"("sku");

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FolioItem" ADD CONSTRAINT "FolioItem_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "MenuCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

### 2. `20260919202946_add_guest_archive`

Source: `prisma/migrations/20260919202946_add_guest_archive/migration.sql` · SHA-256: `806e603f747aaef94f75643073c81195c5f11a0972a87b5c9df031364fc30e3f`

```sql
-- AlterTable
ALTER TABLE "Guest" ADD COLUMN     "isArchived" BOOLEAN NOT NULL DEFAULT false;
```

### 3. `20260920051027_add_inventory_recipes_purchases_wastage`

Source: `prisma/migrations/20260920051027_add_inventory_recipes_purchases_wastage/migration.sql` · SHA-256: `a9821a002cced08b6dd012130e68e6a8cef2c666b6a27f63794ac049d92e4706`

```sql
-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('PURCHASE', 'MEAL_SALE', 'WASTAGE', 'ADJUSTMENT', 'OPENING_BALANCE');

-- CreateEnum
CREATE TYPE "WastageReason" AS ENUM ('SPOILAGE', 'EXPIRED', 'BURNT', 'DAMAGED', 'PREP_WASTE', 'OTHER');

-- AlterTable
ALTER TABLE "InventoryItem" ADD COLUMN     "costPerUnit" DECIMAL(10,4) NOT NULL DEFAULT 0,
ADD COLUMN     "supplier" TEXT,
ALTER COLUMN "currentStock" SET DATA TYPE DECIMAL(12,2),
ALTER COLUMN "reorderLevel" SET DATA TYPE DECIMAL(12,2);

-- CreateTable
CREATE TABLE "Recipe" (
    "id" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "portions" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeIngredient" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "RecipeIngredient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "type" "StockMovementType" NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "beforeQty" DECIMAL(12,2) NOT NULL,
    "afterQty" DECIMAL(12,2) NOT NULL,
    "reference" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "invoiceNumber" TEXT,
    "quantity" DECIMAL(12,2) NOT NULL,
    "unitCost" DECIMAL(10,4) NOT NULL,
    "totalCost" DECIMAL(10,2) NOT NULL,
    "purchaseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wastage" (
    "id" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "reason" "WastageReason" NOT NULL,
    "department" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Wastage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Recipe_menuItemId_key" ON "Recipe"("menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "RecipeIngredient_recipeId_inventoryItemId_key" ON "RecipeIngredient"("recipeId", "inventoryItemId");

-- AddForeignKey
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

### 4. `20260927141709_add_inventory_item_active`

Source: `prisma/migrations/20260927141709_add_inventory_item_active/migration.sql` · SHA-256: `bb41e3c113f8688815a4bb1f8f0a5a7f08f5cca55978e3dc19084c61b0d6d4c9`

```sql
-- AlterTable
ALTER TABLE "InventoryItem" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;
```

### 5. `20260929182000_add_room_is_twin`

Source: `prisma/migrations/20260929182000_add_room_is_twin/migration.sql` · SHA-256: `0389ac85a87eaad02560de75dfd4a6158ce5cdd1d5b362f151d26fb2119125ff`

```sql
-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "isTwin" BOOLEAN NOT NULL DEFAULT false;
```

### 6. `20261001120000_add_wastage_accountability`

Source: `prisma/migrations/20261001120000_add_wastage_accountability/migration.sql` · SHA-256: `b3656e3152670ff778c498f4f1dcdf2a1511fde858e68a04cb518f3db47412f7`

```sql
-- Preserve who was accountable for each wastage event separately from the
-- manager who recorded it. Both fields are nullable so existing history
-- remains valid; the API requires accountability for every new record.
ALTER TABLE "Wastage"
ADD COLUMN "accountableUserId" TEXT,
ADD COLUMN "accountableName" TEXT;

CREATE INDEX "Wastage_accountableUserId_idx" ON "Wastage"("accountableUserId");

ALTER TABLE "Wastage"
ADD CONSTRAINT "Wastage_accountableUserId_fkey"
FOREIGN KEY ("accountableUserId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
```

### 7. `20261001140000_normalize_restaurant_menu_categories`

Source: `prisma/migrations/20261001140000_normalize_restaurant_menu_categories/migration.sql` · SHA-256: `c674e4ca534d5448ec1228cb9a6c0a4174e83c9cd23818534ebbf3284716744e`

```sql
-- Establish the four required Restaurant POS categories with stable IDs.
-- Existing items are preserved: duplicate meal-period categories are merged,
-- and Brunch items are moved into Breakfast before Brunch is removed.
INSERT INTO "MenuCategory" ("id", "name")
VALUES
  ('seed-cat-breakfast', 'Breakfast'),
  ('seed-cat-lunch', 'Lunch'),
  ('seed-cat-dinner', 'Dinner'),
  ('seed-cat-ala-carte', 'Ala carte')
ON CONFLICT ("id") DO NOTHING;

-- Breakfast absorbs duplicate Breakfast categories and all Brunch items.
UPDATE "MenuItem"
SET "categoryId" = 'seed-cat-breakfast'
WHERE "categoryId" IN (
  SELECT "id"
  FROM "MenuCategory"
  WHERE "id" <> 'seed-cat-breakfast'
    AND LOWER(BTRIM("name")) IN ('breakfast', 'brunch')
);
DELETE FROM "MenuCategory"
WHERE "id" <> 'seed-cat-breakfast'
  AND LOWER(BTRIM("name")) IN ('breakfast', 'brunch');
UPDATE "MenuCategory" SET "name" = 'Breakfast' WHERE "id" = 'seed-cat-breakfast';

-- Merge every case/spacing variation of Lunch into one category.
UPDATE "MenuItem"
SET "categoryId" = 'seed-cat-lunch'
WHERE "categoryId" IN (
  SELECT "id"
  FROM "MenuCategory"
  WHERE "id" <> 'seed-cat-lunch'
    AND LOWER(BTRIM("name")) = 'lunch'
);
DELETE FROM "MenuCategory"
WHERE "id" <> 'seed-cat-lunch'
  AND LOWER(BTRIM("name")) = 'lunch';
UPDATE "MenuCategory" SET "name" = 'Lunch' WHERE "id" = 'seed-cat-lunch';

-- Merge duplicate Dinner categories.
UPDATE "MenuItem"
SET "categoryId" = 'seed-cat-dinner'
WHERE "categoryId" IN (
  SELECT "id"
  FROM "MenuCategory"
  WHERE "id" <> 'seed-cat-dinner'
    AND LOWER(BTRIM("name")) = 'dinner'
);
DELETE FROM "MenuCategory"
WHERE "id" <> 'seed-cat-dinner'
  AND LOWER(BTRIM("name")) = 'dinner';
UPDATE "MenuCategory" SET "name" = 'Dinner' WHERE "id" = 'seed-cat-dinner';

-- Normalize common spellings of Ala carte without touching unrelated
-- categories such as Drinks or Desserts.
UPDATE "MenuItem"
SET "categoryId" = 'seed-cat-ala-carte'
WHERE "categoryId" IN (
  SELECT "id"
  FROM "MenuCategory"
  WHERE "id" <> 'seed-cat-ala-carte'
    AND LOWER(BTRIM("name")) IN (
      'ala carte',
      'a la carte',
      'à la carte',
      'ala-carte',
      'a-la-carte'
    )
);
DELETE FROM "MenuCategory"
WHERE "id" <> 'seed-cat-ala-carte'
  AND LOWER(BTRIM("name")) IN (
    'ala carte',
    'a la carte',
    'à la carte',
    'ala-carte',
    'a-la-carte'
  );
UPDATE "MenuCategory" SET "name" = 'Ala carte' WHERE "id" = 'seed-cat-ala-carte';
```

### 8. `20261001160000_add_dashboard_query_indexes`

Source: `prisma/migrations/20261001160000_add_dashboard_query_indexes/migration.sql` · SHA-256: `fa0d4ae5ab7232e70181e0b960147dc53aa2523a172389f7a5fd76ed92cad576`

```sql
-- Index the filters and joins used on every Restaurant POS and Front Desk
-- dashboard load. These are additive indexes and do not alter business data.
CREATE INDEX "Reservation_status_checkInDate_idx"
ON "Reservation"("status", "checkInDate");

CREATE INDEX "Reservation_status_checkOutDate_idx"
ON "Reservation"("status", "checkOutDate");

CREATE INDEX "Folio_isClosed_idx"
ON "Folio"("isClosed");

CREATE INDEX "Folio_reservationId_idx"
ON "Folio"("reservationId");

CREATE INDEX "FolioItem_type_createdAt_idx"
ON "FolioItem"("type", "createdAt");

CREATE INDEX "MenuItem_categoryId_isActive_idx"
ON "MenuItem"("categoryId", "isActive");
```

### 9. `20261001180000_add_room_active_status`

Source: `prisma/migrations/20261001180000_add_room_active_status/migration.sql` · SHA-256: `4160536ebf785d59fd8ab03cdc855d1a0eeba07bdf45e44ce1b7367c275c65f1`

```sql
-- Preserve reservation, folio, housekeeping, and maintenance history when a
-- room is removed from the hotel's active inventory.
ALTER TABLE "Room"
ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
```

### 10. `20261002090000_remove_room_is_twin`

Source: `prisma/migrations/20261002090000_remove_room_is_twin/migration.sql` · SHA-256: `0706ad6e45a010c35c816b501a4f4fa572fa0922ae27c3b14677922086239019`

```sql
-- Rooms 27 and 28 were flagged as fixed twin-bed rooms, which locked them to a
-- Twin tariff and blocked every other occupancy. Occupancy is now chosen per
-- booking for every room, so the flag goes away and all rooms behave alike.
ALTER TABLE "Room" DROP COLUMN "isTwin";
```

### 11. `20261002090100_add_half_board_meal_plan`

Source: `prisma/migrations/20261002090100_add_half_board_meal_plan/migration.sql` · SHA-256: `d0b63ca8bbb9407a10aa0c7a9252791c9d491c7f29085bfa096b65c9be6386f9`

```sql
-- Adds Half Board to the meal plans the hotel can sell.
-- Safe to run on a live database: it only widens the allowed values. The
-- existing rows and tariffs are untouched.
ALTER TYPE "MealPlan" ADD VALUE 'HALF_BOARD';
```

### 12. `20261002090200_add_half_board_tariffs`

Source: `prisma/migrations/20261002090200_add_half_board_tariffs/migration.sql` · SHA-256: `8b53d7bdbb230b8e89ea4c0465ae16dad7a19741858db9f66aae9b3ab0fb4f46`

```sql
-- Half Board nightly rates for Axis Hotel Nakuru.
-- Separate migration from the enum change above on purpose: PostgreSQL cannot
-- use a new enum value in the same transaction that created it.
--
-- ON CONFLICT DO NOTHING means a price edited in the Rooms screen is never
-- overwritten by a later deploy.
INSERT INTO "RoomType" ("id", "name", "baseRate", "capacity", "mealPlan", "amenities", "createdAt", "updatedAt")
VALUES
  ('tariff-single-hb', 'Single — Half Board', 3400, 1, 'HALF_BOARD', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('tariff-double-hb', 'Double — Half Board', 5300, 2, 'HALF_BOARD', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('tariff-triple-hb', 'Twin — Half Board',   5800, 2, 'HALF_BOARD', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
```

### 13. `20261008123000_multi_tenant_saas_init`

Source: `prisma/migrations/20261008123000_multi_tenant_saas_init/migration.sql` · SHA-256: `1699ad5263e6870210b92292bfde03aa10fb173f3ca4d39a59036a00f602663a`

```sql
-- Convert the existing single-hotel schema into a tenant-scoped schema.
-- This migration intentionally alters and backfills the tables established by
-- the preceding migrations; it is not a second initial-schema snapshot.

-- New tenancy-specific enums. Application enums already created by the
-- single-hotel migrations (RoomStatus, MealPlan, etc.) are reused below.
CREATE TYPE "PlatformRole" AS ENUM ('PLATFORM_SUPER_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING');
CREATE TYPE "HotelRole" AS ENUM ('HOTEL_OWNER', 'HOTEL_ADMIN', 'MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPER', 'WAITER', 'CASHIER', 'TECHNICIAN');
CREATE TYPE "HotelStatus" AS ENUM ('ACTIVE', 'TRIALING', 'SUSPENDED', 'CANCELLED');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'INVITED');
CREATE TYPE "NotificationType" AS ENUM ('SYSTEM', 'RESERVATION', 'HOUSEKEEPING', 'MAINTENANCE', 'STOCK_ALERT', 'BILLING');

CREATE TABLE "Hotel" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "logo" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "address" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'KES',
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Nairobi',
    "settings" JSONB,
    "status" "HotelStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Hotel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HotelMembership" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "role" "HotelRole" NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "HotelMembership_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Hotel_slug_key" ON "Hotel"("slug");
CREATE INDEX "Hotel_status_idx" ON "Hotel"("status");
CREATE UNIQUE INDEX "HotelMembership_userId_hotelId_key" ON "HotelMembership"("userId", "hotelId");
CREATE INDEX "HotelMembership_hotelId_role_idx" ON "HotelMembership"("hotelId", "role");
CREATE INDEX "HotelMembership_userId_status_idx" ON "HotelMembership"("userId", "status");

-- The old application had one property and stored property-wide rows without
-- tenant IDs. Keep that data together under a deterministic, clearly named
-- legacy tenant so every existing row receives an explicit owner.
INSERT INTO "Hotel" ("id", "name", "slug", "currency", "timezone", "status", "createdAt", "updatedAt")
VALUES ('legacy-hotel', 'Legacy Hotel', 'legacy-hotel', 'KES', 'Africa/Nairobi', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

-- Move the old per-user role into the new tenant membership relation. Legacy
-- ADMIN users had the broadest property privileges and become hotel owners;
-- all other role labels map one-to-one to their tenant-scoped equivalents.
ALTER TABLE "User" ADD COLUMN "platformRole" "PlatformRole";
INSERT INTO "HotelMembership" ("id", "userId", "hotelId", "role", "status", "createdAt", "updatedAt")
SELECT
    'legacy-membership:' || "id",
    "id",
    'legacy-hotel',
    CASE "role"::TEXT
      WHEN 'ADMIN' THEN 'HOTEL_OWNER'::"HotelRole"
      WHEN 'MANAGER' THEN 'MANAGER'::"HotelRole"
      WHEN 'RECEPTIONIST' THEN 'RECEPTIONIST'::"HotelRole"
      WHEN 'HOUSEKEEPER' THEN 'HOUSEKEEPER'::"HotelRole"
      WHEN 'WAITER' THEN 'WAITER'::"HotelRole"
      WHEN 'CASHIER' THEN 'CASHIER'::"HotelRole"
      WHEN 'ACCOUNTANT' THEN 'ACCOUNTANT'::"HotelRole"
      WHEN 'TECHNICIAN' THEN 'TECHNICIAN'::"HotelRole"
    END,
    'ACTIVE', "createdAt", CURRENT_TIMESTAMP
FROM "User";
ALTER TABLE "User" DROP COLUMN "role";
DROP TYPE "RoleName";

-- Add tenant ownership before introducing tenant-scoped constraints. The
-- backfill is safe because this migration creates exactly one legacy tenant.
ALTER TABLE "RoomType" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Room" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Guest" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Reservation" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Folio" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "PaymentMethod" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "HousekeepingTask" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "MaintenanceTicket" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "MenuCategory" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "MenuItem" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Order" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "InventoryItem" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "StockMovement" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Purchase" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Wastage" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Expense" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "hotelId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "hotelId" TEXT;

UPDATE "RoomType" SET "hotelId" = 'legacy-hotel';
UPDATE "Room" SET "hotelId" = 'legacy-hotel';
UPDATE "Guest" SET "hotelId" = 'legacy-hotel';
UPDATE "Reservation" SET "hotelId" = 'legacy-hotel';
UPDATE "Folio" SET "hotelId" = 'legacy-hotel';
UPDATE "PaymentMethod" SET "hotelId" = 'legacy-hotel';
UPDATE "Payment" SET "hotelId" = 'legacy-hotel';
UPDATE "HousekeepingTask" SET "hotelId" = 'legacy-hotel';
UPDATE "MaintenanceTicket" SET "hotelId" = 'legacy-hotel';
UPDATE "MenuCategory" SET "hotelId" = 'legacy-hotel';
UPDATE "MenuItem" SET "hotelId" = 'legacy-hotel';
UPDATE "Order" SET "hotelId" = 'legacy-hotel';
UPDATE "InventoryItem" SET "hotelId" = 'legacy-hotel';
UPDATE "StockMovement" SET "hotelId" = 'legacy-hotel';
UPDATE "Purchase" SET "hotelId" = 'legacy-hotel';
UPDATE "Wastage" SET "hotelId" = 'legacy-hotel';
UPDATE "Expense" SET "hotelId" = 'legacy-hotel';
UPDATE "Notification" SET "hotelId" = 'legacy-hotel';
UPDATE "AuditLog" SET "hotelId" = 'legacy-hotel';

ALTER TABLE "RoomType" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Room" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Guest" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Reservation" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Folio" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "PaymentMethod" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Payment" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "HousekeepingTask" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "MaintenanceTicket" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "MenuCategory" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "MenuItem" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Order" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "InventoryItem" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "StockMovement" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Purchase" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Wastage" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Expense" ALTER COLUMN "hotelId" SET NOT NULL;
ALTER TABLE "Notification" ALTER COLUMN "hotelId" SET NOT NULL;

-- Redesign notifications and audit records without discarding their history.
ALTER TABLE "Notification" ADD COLUMN "userId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "type" "NotificationType" NOT NULL DEFAULT 'SYSTEM';
ALTER TABLE "Notification" RENAME COLUMN "body" TO "message";
UPDATE "Notification" SET "message" = '' WHERE "message" IS NULL;
ALTER TABLE "Notification" ALTER COLUMN "message" SET NOT NULL;

ALTER TABLE "AuditLog" ADD COLUMN "entity" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN "metadata" JSONB;
ALTER TABLE "AuditLog" ADD COLUMN "ipAddress" TEXT;
UPDATE "AuditLog"
SET "entity" = COALESCE("entityType", 'System'),
    "metadata" = NULLIF(
      jsonb_strip_nulls(jsonb_build_object('before', "before", 'after', "after", 'reason', "reason")),
      '{}'::JSONB
    );
ALTER TABLE "AuditLog" ALTER COLUMN "entity" SET NOT NULL;
ALTER TABLE "AuditLog" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "AuditLog" DROP COLUMN "entityType";
ALTER TABLE "AuditLog" DROP COLUMN "before";
ALTER TABLE "AuditLog" DROP COLUMN "after";
ALTER TABLE "AuditLog" DROP COLUMN "reason";

-- A category can share a label with another tenant, but duplicate labels in
-- this one legacy tenant cannot satisfy the target tenant-scoped unique key.
WITH ranked_categories AS (
  SELECT "id", FIRST_VALUE("id") OVER (PARTITION BY "name" ORDER BY "id") AS "keepId",
         ROW_NUMBER() OVER (PARTITION BY "name" ORDER BY "id") AS "ordinal"
  FROM "MenuCategory"
)
UPDATE "MenuItem" AS item
SET "categoryId" = ranked_categories."keepId"
FROM ranked_categories
WHERE ranked_categories."ordinal" > 1 AND item."categoryId" = ranked_categories."id";
WITH ranked_categories AS (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "name" ORDER BY "id") AS "ordinal"
  FROM "MenuCategory"
)
DELETE FROM "MenuCategory" AS category
USING ranked_categories
WHERE category."id" = ranked_categories."id" AND ranked_categories."ordinal" > 1;

-- Remove the former global uniqueness and non-tenant dashboard indexes. The
-- tenant-scoped replacements below retain the uniqueness guarantees.
DROP INDEX "Room_number_key";
DROP INDEX "Reservation_code_key";
DROP INDEX "PaymentMethod_name_key";
DROP INDEX "InventoryItem_sku_key";
DROP INDEX "Reservation_status_checkInDate_idx";
DROP INDEX "Reservation_status_checkOutDate_idx";
DROP INDEX "Folio_isClosed_idx";
DROP INDEX "Folio_reservationId_idx";
DROP INDEX "MenuItem_categoryId_isActive_idx";

-- Composite target keys allow tenant ID to participate in cross-table FKs.
CREATE UNIQUE INDEX "RoomType_id_hotelId_key" ON "RoomType"("id", "hotelId");
CREATE UNIQUE INDEX "Room_id_hotelId_key" ON "Room"("id", "hotelId");
CREATE UNIQUE INDEX "Room_hotelId_number_key" ON "Room"("hotelId", "number");
CREATE UNIQUE INDEX "Guest_id_hotelId_key" ON "Guest"("id", "hotelId");
CREATE UNIQUE INDEX "Reservation_hotelId_code_key" ON "Reservation"("hotelId", "code");
CREATE UNIQUE INDEX "Reservation_id_hotelId_key" ON "Reservation"("id", "hotelId");
CREATE UNIQUE INDEX "Folio_id_hotelId_key" ON "Folio"("id", "hotelId");
CREATE UNIQUE INDEX "PaymentMethod_hotelId_name_key" ON "PaymentMethod"("hotelId", "name");
CREATE UNIQUE INDEX "PaymentMethod_id_hotelId_key" ON "PaymentMethod"("id", "hotelId");
CREATE UNIQUE INDEX "Payment_id_hotelId_key" ON "Payment"("id", "hotelId");
CREATE UNIQUE INDEX "MenuCategory_hotelId_name_key" ON "MenuCategory"("hotelId", "name");
CREATE UNIQUE INDEX "MenuCategory_id_hotelId_key" ON "MenuCategory"("id", "hotelId");
CREATE UNIQUE INDEX "MenuItem_id_hotelId_key" ON "MenuItem"("id", "hotelId");
CREATE UNIQUE INDEX "Order_id_hotelId_key" ON "Order"("id", "hotelId");
CREATE UNIQUE INDEX "InventoryItem_hotelId_sku_key" ON "InventoryItem"("hotelId", "sku");
CREATE UNIQUE INDEX "InventoryItem_id_hotelId_key" ON "InventoryItem"("id", "hotelId");

CREATE INDEX "RoomType_hotelId_idx" ON "RoomType"("hotelId");
CREATE INDEX "Room_hotelId_status_idx" ON "Room"("hotelId", "status");
CREATE INDEX "Room_hotelId_isActive_idx" ON "Room"("hotelId", "isActive");
CREATE INDEX "Guest_hotelId_fullName_idx" ON "Guest"("hotelId", "fullName");
CREATE INDEX "Guest_hotelId_isArchived_idx" ON "Guest"("hotelId", "isArchived");
CREATE INDEX "Reservation_hotelId_checkInDate_idx" ON "Reservation"("hotelId", "checkInDate");
CREATE INDEX "Reservation_hotelId_checkOutDate_idx" ON "Reservation"("hotelId", "checkOutDate");
CREATE INDEX "Reservation_hotelId_status_idx" ON "Reservation"("hotelId", "status");
CREATE INDEX "Folio_hotelId_isClosed_idx" ON "Folio"("hotelId", "isClosed");
CREATE INDEX "Folio_hotelId_reservationId_idx" ON "Folio"("hotelId", "reservationId");
CREATE INDEX "FolioItem_folioId_type_idx" ON "FolioItem"("folioId", "type");
CREATE INDEX "PaymentMethod_hotelId_isActive_idx" ON "PaymentMethod"("hotelId", "isActive");
CREATE INDEX "Payment_hotelId_createdAt_idx" ON "Payment"("hotelId", "createdAt");
CREATE INDEX "Payment_hotelId_folioId_idx" ON "Payment"("hotelId", "folioId");
CREATE INDEX "HousekeepingTask_hotelId_status_idx" ON "HousekeepingTask"("hotelId", "status");
CREATE INDEX "HousekeepingTask_hotelId_roomId_idx" ON "HousekeepingTask"("hotelId", "roomId");
CREATE INDEX "MaintenanceTicket_hotelId_status_idx" ON "MaintenanceTicket"("hotelId", "status");
CREATE INDEX "MaintenanceTicket_hotelId_roomId_idx" ON "MaintenanceTicket"("hotelId", "roomId");
CREATE INDEX "MenuCategory_hotelId_idx" ON "MenuCategory"("hotelId");
CREATE INDEX "MenuItem_hotelId_categoryId_isActive_idx" ON "MenuItem"("hotelId", "categoryId", "isActive");
CREATE INDEX "MenuItem_hotelId_isActive_idx" ON "MenuItem"("hotelId", "isActive");
CREATE INDEX "Order_hotelId_createdAt_idx" ON "Order"("hotelId", "createdAt");
CREATE INDEX "Order_hotelId_folioId_idx" ON "Order"("hotelId", "folioId");
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");
CREATE INDEX "InventoryItem_hotelId_category_idx" ON "InventoryItem"("hotelId", "category");
CREATE INDEX "InventoryItem_hotelId_isActive_idx" ON "InventoryItem"("hotelId", "isActive");
CREATE INDEX "StockMovement_hotelId_createdAt_idx" ON "StockMovement"("hotelId", "createdAt");
CREATE INDEX "StockMovement_hotelId_inventoryItemId_idx" ON "StockMovement"("hotelId", "inventoryItemId");
CREATE INDEX "Purchase_hotelId_purchaseDate_idx" ON "Purchase"("hotelId", "purchaseDate");
CREATE INDEX "Purchase_hotelId_inventoryItemId_idx" ON "Purchase"("hotelId", "inventoryItemId");
CREATE INDEX "Wastage_hotelId_createdAt_idx" ON "Wastage"("hotelId", "createdAt");
CREATE INDEX "Wastage_hotelId_inventoryItemId_idx" ON "Wastage"("hotelId", "inventoryItemId");
CREATE INDEX "Expense_hotelId_createdAt_idx" ON "Expense"("hotelId", "createdAt");
CREATE INDEX "Expense_hotelId_status_idx" ON "Expense"("hotelId", "status");
CREATE INDEX "Notification_hotelId_isRead_idx" ON "Notification"("hotelId", "isRead");
CREATE INDEX "Notification_hotelId_userId_isRead_idx" ON "Notification"("hotelId", "userId", "isRead");
CREATE INDEX "Notification_hotelId_createdAt_idx" ON "Notification"("hotelId", "createdAt");
CREATE INDEX "AuditLog_hotelId_createdAt_idx" ON "AuditLog"("hotelId", "createdAt");
CREATE INDEX "AuditLog_hotelId_entity_entityId_idx" ON "AuditLog"("hotelId", "entity", "entityId");

-- Replace foreign keys whose target now includes tenant ownership. Existing
-- user-only relations (creator, cashier, assignee, etc.) remain intact.
ALTER TABLE "Room" DROP CONSTRAINT "Room_roomTypeId_fkey";
ALTER TABLE "Room" ADD CONSTRAINT "Room_roomTypeId_hotelId_fkey"
  FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Reservation" DROP CONSTRAINT "Reservation_guestId_fkey";
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_guestId_hotelId_fkey"
  FOREIGN KEY ("guestId", "hotelId") REFERENCES "Guest"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReservationRoom" DROP CONSTRAINT "ReservationRoom_reservationId_fkey";
ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_reservationId_fkey"
  FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Folio" DROP CONSTRAINT "Folio_guestId_fkey";
ALTER TABLE "Folio" DROP CONSTRAINT "Folio_reservationId_fkey";
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_guestId_hotelId_fkey"
  FOREIGN KEY ("guestId", "hotelId") REFERENCES "Guest"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_reservationId_hotelId_fkey"
  FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "FolioItem" DROP CONSTRAINT "FolioItem_folioId_fkey";
ALTER TABLE "FolioItem" ADD CONSTRAINT "FolioItem_folioId_fkey"
  FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Payment" DROP CONSTRAINT "Payment_folioId_fkey";
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_paymentMethodId_fkey";
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_folioId_hotelId_fkey"
  FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_paymentMethodId_hotelId_fkey"
  FOREIGN KEY ("paymentMethodId", "hotelId") REFERENCES "PaymentMethod"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "HousekeepingTask" DROP CONSTRAINT "HousekeepingTask_roomId_fkey";
ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_roomId_hotelId_fkey"
  FOREIGN KEY ("roomId", "hotelId") REFERENCES "Room"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MaintenanceTicket" DROP CONSTRAINT "MaintenanceTicket_roomId_fkey";
ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_roomId_hotelId_fkey"
  FOREIGN KEY ("roomId", "hotelId") REFERENCES "Room"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MenuItem" DROP CONSTRAINT "MenuItem_categoryId_fkey";
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_categoryId_hotelId_fkey"
  FOREIGN KEY ("categoryId", "hotelId") REFERENCES "MenuCategory"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Order" DROP CONSTRAINT "Order_paymentMethodId_fkey";
ALTER TABLE "Order" DROP CONSTRAINT "Order_folioId_fkey";
ALTER TABLE "Order" ADD CONSTRAINT "Order_paymentMethodId_hotelId_fkey"
  FOREIGN KEY ("paymentMethodId", "hotelId") REFERENCES "PaymentMethod"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_folioId_hotelId_fkey"
  FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OrderItem" DROP CONSTRAINT "OrderItem_orderId_fkey";
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StockMovement" DROP CONSTRAINT "StockMovement_inventoryItemId_fkey";
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_inventoryItemId_hotelId_fkey"
  FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Purchase" DROP CONSTRAINT "Purchase_inventoryItemId_fkey";
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_inventoryItemId_hotelId_fkey"
  FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Wastage" DROP CONSTRAINT "Wastage_inventoryItemId_fkey";
ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_inventoryItemId_hotelId_fkey"
  FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_userId_fkey";
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant ownership FKs. All required tenant columns were backfilled above.
ALTER TABLE "HotelMembership" ADD CONSTRAINT "HotelMembership_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HotelMembership" ADD CONSTRAINT "HotelMembership_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoomType" ADD CONSTRAINT "RoomType_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Room" ADD CONSTRAINT "Room_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Folio" ADD CONSTRAINT "Folio_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MenuCategory" ADD CONSTRAINT "MenuCategory_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_hotelId_fkey"
  FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

### 14. `20261012063000_add_payment_idempotency_key`

Source: `prisma/migrations/20261012063000_add_payment_idempotency_key/migration.sql` · SHA-256: `2683be13a89c9a8c0b4d2b238246a35ff7c5e9c66371943aa8f29168c1603b46`

```sql
-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_hotelId_idempotencyKey_key" ON "Payment"("hotelId", "idempotencyKey");
```

### 15. `20261014020000_add_payment_request_fingerprint`

Source: `prisma/migrations/20261014020000_add_payment_request_fingerprint/migration.sql` · SHA-256: `1f30e7497b0eabec94f1d8c9433a4bc2f7ff839d155e52f89ca3d74dae48c164`

```sql
-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "requestFingerprint" TEXT;
```

### 16. `20261019000000_add_saas_subscription`

Source: `prisma/migrations/20261019000000_add_saas_subscription/migration.sql` · SHA-256: `3735b733c5c6a4698deec0a383ad8f1f8ef364c4e0498bdd1bb9e420496a7d02`

```sql
-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'YEARLY');

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "planId" TEXT NOT NULL DEFAULT 'STARTER',
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
    "trialStartsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trialEndsAt" TIMESTAMP(3),
    "currentPeriodStartsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "currentPeriodEndsAt" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "canceledAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "suspensionReason" TEXT,
    "billingInterval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
    "amount" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    "currency" TEXT NOT NULL DEFAULT 'KES',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_hotelId_key" ON "Subscription"("hotelId");

-- CreateIndex
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE INDEX "Subscription_planId_idx" ON "Subscription"("planId");

-- CreateIndex
CREATE INDEX "Subscription_trialEndsAt_idx" ON "Subscription"("trialEndsAt");

-- CreateIndex
CREATE INDEX "Subscription_currentPeriodEndsAt_idx" ON "Subscription"("currentPeriodEndsAt");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

### 17. `20261027100000_add_membership_department`

Source: `prisma/migrations/20261027100000_add_membership_department/migration.sql` · SHA-256: `55f96198ca2c6ac796f5c8b994df6cdf792b7f093d20d8e8451a7a43c72845fa`

```sql
-- Department is hotel-specific staff metadata, not a global user profile field.
-- Add it as nullable; keep User.department for compatibility during transition.
ALTER TABLE "HotelMembership" ADD COLUMN "department" TEXT;

-- A legacy user department is unambiguous only when the user has exactly one
-- hotel membership. Leave multi-hotel memberships NULL rather than guessing.
UPDATE "HotelMembership" AS membership
SET "department" = staff."department"
FROM "User" AS staff
WHERE staff."id" = membership."userId"
  AND staff."department" IS NOT NULL
  AND membership."department" IS NULL
  AND (
    SELECT COUNT(*)
    FROM "HotelMembership" AS membership_count
    WHERE membership_count."userId" = membership."userId"
  ) = 1;
```

### 18. `20261029120000_add_pos_charge_to_room_idempotency`

Source: `prisma/migrations/20261029120000_add_pos_charge_to_room_idempotency/migration.sql` · SHA-256: `9def0c0754c81f821ac6842ae33eda8153c1473c0c564aa3098c97c0b9dd377e`

```sql
-- Restaurant charge-to-room idempotency.
--
-- A room charge settles no money: it creates an OPEN order, a folio item and a
-- guest balance, so it must never be recorded as a Payment. `Order` is the
-- durable record of the sale, therefore the retry identity lives on `Order`.
--
-- The three columns stay nullable so every historical order and every
-- non-idempotent order stays valid. PostgreSQL treats NULLs as distinct in a
-- unique index, so rows without a key never collide.
--
-- Safe on a populated table: the columns are new, so no backfill, rewrite or
-- duplicate check is required before the unique index is created.
--
-- Re-runnable: every statement is guarded with IF NOT EXISTS or an explicit
-- catalog check, so a deploy that dies half-way can be retried without manual
-- repair. Nothing here deletes or rewrites existing rows.

ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "idempotencyOperation" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "requestFingerprint" TEXT;

-- Prisma: @@unique([hotelId, idempotencyOperation, idempotencyKey])
-- Operations are namespaced per hotel, so the same client key can be reused by
-- another hotel or another operation without colliding.
CREATE UNIQUE INDEX IF NOT EXISTS "Order_hotelId_idempotencyOperation_idempotencyKey_key"
  ON "Order"("hotelId", "idempotencyOperation", "idempotencyKey");

-- The API always writes the triple together (see
-- app/api/restaurant/charge-to-room/route.ts). Enforce that invariant in the
-- database rather than trusting every future writer: a partially populated
-- tuple would silently weaken the unique guard because NULLs are distinct.
-- Prisma does not model CHECK constraints, so this is invisible to the
-- generated client but is still enforced by PostgreSQL.
DO $order_idempotency_check$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'Order_idempotency_triple_check'
      AND conrelid = '"Order"'::regclass
  ) THEN
    ALTER TABLE "Order"
      ADD CONSTRAINT "Order_idempotency_triple_check" CHECK (
        (
          "idempotencyOperation" IS NULL
          AND "idempotencyKey" IS NULL
          AND "requestFingerprint" IS NULL
        )
        OR (
          "idempotencyOperation" IS NOT NULL
          AND "idempotencyKey" IS NOT NULL
          AND "requestFingerprint" IS NOT NULL
          AND btrim("idempotencyOperation") <> ''
          AND btrim("idempotencyKey") <> ''
          AND btrim("requestFingerprint") <> ''
        )
      );
  END IF;
END
$order_idempotency_check$;
```

### 19. `20261029130000_add_tenant_composite_join_fks`

Source: `prisma/migrations/20261029130000_add_tenant_composite_join_fks/migration.sql` · SHA-256: `f2c5e918f612eb6ce7e5a1aaa12315821ef5f881ffb3c64dc77b472806abfab8`

```sql
-- Tenant-scoped composite join keys.
--
-- ReservationRoom, Recipe, RecipeIngredient and OrderItem are join/dependent
-- rows whose tenant was previously implied by their parent. Single-column
-- foreign keys prove the parent exists but not that both parents agree on the
-- tenant, so a cross-tenant link could be created even though every individual
-- reference was valid. This migration copies the tenant key from the
-- authoritative parent and then replaces the single-column foreign keys with
-- composite (id, hotelId) foreign keys so PostgreSQL rejects such links.
--
-- Fail-closed by design: every data precondition runs BEFORE the first DDL
-- statement. A conflicted database is left untouched and the deploy aborts
-- with an actionable message instead of the migration silently "repairing"
-- data.
--
-- Re-runnable: columns, indexes, constraints and foreign keys are guarded, and
-- the backfills are idempotent. If a deploy is interrupted half-way, fixing the
-- reported problem and re-running this file converges on the same schema. The
-- guards do not weaken the prechecks: a conflicting row still aborts the run.
--
-- Deployment note: the added tenant columns are NOT NULL, so application writers
-- must be paused (or already be the version that supplies hotelId) across the
-- deploy. See docs/migration-strategy.md.

-- ---------------------------------------------------------------------------
-- Prechecks
-- ---------------------------------------------------------------------------

DO $reservation_room_precheck$
DECLARE
  cross_tenant bigint;
  orphaned bigint;
BEGIN
  SELECT count(*) INTO cross_tenant
  FROM "ReservationRoom" rr
  JOIN "Reservation" r ON r."id" = rr."reservationId"
  JOIN "Room" rm ON rm."id" = rr."roomId"
  WHERE r."hotelId" <> rm."hotelId";

  IF cross_tenant > 0 THEN
    RAISE EXCEPTION 'Tenant-integrity precheck failed: ReservationRoom has % row(s) whose reservation and room belong to different hotels', cross_tenant
      USING HINT = 'Resolve or remove each conflicting link with owner approval, then re-run this migration. Nothing was changed.';
  END IF;

  SELECT count(*) INTO orphaned
  FROM "ReservationRoom" rr
  LEFT JOIN "Reservation" r ON r."id" = rr."reservationId"
  LEFT JOIN "Room" rm ON rm."id" = rr."roomId"
  WHERE r."id" IS NULL OR rm."id" IS NULL;

  IF orphaned > 0 THEN
    RAISE EXCEPTION 'Tenant-integrity precheck failed: ReservationRoom has % row(s) with a missing reservation or room', orphaned
      USING HINT = 'Nothing was changed. Restore the referenced rows or delete the orphaned links first.';
  END IF;
END
$reservation_room_precheck$;

DO $recipe_ingredient_precheck$
DECLARE
  cross_tenant bigint;
  orphaned bigint;
BEGIN
  SELECT count(*) INTO cross_tenant
  FROM "RecipeIngredient" ri
  JOIN "Recipe" rec ON rec."id" = ri."recipeId"
  JOIN "MenuItem" mi ON mi."id" = rec."menuItemId"
  JOIN "InventoryItem" ii ON ii."id" = ri."inventoryItemId"
  WHERE mi."hotelId" <> ii."hotelId";

  IF cross_tenant > 0 THEN
    RAISE EXCEPTION 'Tenant-integrity precheck failed: RecipeIngredient has % row(s) whose recipe and inventory item belong to different hotels', cross_tenant
      USING HINT = 'Resolve or remove each conflicting ingredient with owner approval, then re-run this migration. Nothing was changed.';
  END IF;

  SELECT count(*) INTO orphaned
  FROM "RecipeIngredient" ri
  LEFT JOIN "Recipe" rec ON rec."id" = ri."recipeId"
  LEFT JOIN "MenuItem" mi ON mi."id" = rec."menuItemId"
  LEFT JOIN "InventoryItem" ii ON ii."id" = ri."inventoryItemId"
  WHERE rec."id" IS NULL OR mi."id" IS NULL OR ii."id" IS NULL;

  IF orphaned > 0 THEN
    RAISE EXCEPTION 'Tenant-integrity precheck failed: RecipeIngredient has % row(s) with a missing recipe, menu item or inventory item', orphaned
      USING HINT = 'Nothing was changed. Restore the referenced rows or delete the orphaned ingredients first.';
  END IF;
END
$recipe_ingredient_precheck$;

-- OrderItem.menuItemId has no foreign key before this migration, so this is the
-- only guard against dangling as well as cross-tenant menu references.
DO $order_item_precheck$
DECLARE
  missing_menu_items bigint;
  cross_tenant bigint;
  orphaned_orders bigint;
BEGIN
  SELECT count(*) INTO orphaned_orders
  FROM "OrderItem" oi
  LEFT JOIN "Order" o ON o."id" = oi."orderId"
  WHERE o."id" IS NULL;

  IF orphaned_orders > 0 THEN
    RAISE EXCEPTION 'Tenant-integrity precheck failed: OrderItem has % row(s) with a missing order', orphaned_orders
      USING HINT = 'Nothing was changed. Restore the referenced order or delete the orphaned lines first.';
  END IF;

  SELECT
    count(*) FILTER (WHERE mi."id" IS NULL),
    count(*) FILTER (WHERE mi."id" IS NOT NULL AND mi."hotelId" <> o."hotelId")
  INTO missing_menu_items, cross_tenant
  FROM "OrderItem" oi
  JOIN "Order" o ON o."id" = oi."orderId"
  LEFT JOIN "MenuItem" mi ON mi."id" = oi."menuItemId"
  WHERE oi."menuItemId" IS NOT NULL;

  IF missing_menu_items > 0 THEN
    RAISE EXCEPTION 'Tenant-integrity precheck failed: OrderItem has % row(s) referencing a menu item that no longer exists', missing_menu_items
      USING HINT = 'Nothing was changed. Restore the menu item or clear the reference before re-running.';
  END IF;

  IF cross_tenant > 0 THEN
    RAISE EXCEPTION 'Tenant-integrity precheck failed: OrderItem has % row(s) referencing another hotel''s menu item', cross_tenant
      USING HINT = 'Resolve or remove each conflicting line with owner approval, then re-run this migration. Nothing was changed.';
  END IF;
END
$order_item_precheck$;

-- ---------------------------------------------------------------------------
-- ReservationRoom: tenant inherited from Reservation
-- ---------------------------------------------------------------------------

ALTER TABLE "ReservationRoom" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;

-- Idempotent backfill: rows already carrying the correct tenant are untouched,
-- and a row can never be moved to a different tenant by re-running this file.
UPDATE "ReservationRoom" rr
SET "hotelId" = r."hotelId"
FROM "Reservation" r
WHERE r."id" = rr."reservationId"
  AND rr."hotelId" IS DISTINCT FROM r."hotelId";

ALTER TABLE "ReservationRoom" ALTER COLUMN "hotelId" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "ReservationRoom_hotelId_idx" ON "ReservationRoom"("hotelId");
-- Child-side index for the (roomId, hotelId) reference: without it every parent
-- Room delete/update scans the whole join table for dependent rows.
CREATE INDEX IF NOT EXISTS "ReservationRoom_roomId_hotelId_idx" ON "ReservationRoom"("roomId", "hotelId");

ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_reservationId_fkey";
ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_roomId_fkey";
ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_reservationId_hotelId_fkey";
ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_roomId_hotelId_fkey";
ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_reservationId_hotelId_fkey"
  FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_roomId_hotelId_fkey"
  FOREIGN KEY ("roomId", "hotelId") REFERENCES "Room"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Recipe: tenant inherited from MenuItem
-- ---------------------------------------------------------------------------

ALTER TABLE "Recipe" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;

UPDATE "Recipe" rec
SET "hotelId" = mi."hotelId"
FROM "MenuItem" mi
WHERE mi."id" = rec."menuItemId"
  AND rec."hotelId" IS DISTINCT FROM mi."hotelId";

ALTER TABLE "Recipe" ALTER COLUMN "hotelId" SET NOT NULL;

-- Referenced by the RecipeIngredient composite foreign key below.
CREATE UNIQUE INDEX IF NOT EXISTS "Recipe_id_hotelId_key" ON "Recipe"("id", "hotelId");
CREATE UNIQUE INDEX IF NOT EXISTS "Recipe_menuItemId_hotelId_key" ON "Recipe"("menuItemId", "hotelId");

ALTER TABLE "Recipe" DROP CONSTRAINT IF EXISTS "Recipe_menuItemId_fkey";
ALTER TABLE "Recipe" DROP CONSTRAINT IF EXISTS "Recipe_menuItemId_hotelId_fkey";
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_menuItemId_hotelId_fkey"
  FOREIGN KEY ("menuItemId", "hotelId") REFERENCES "MenuItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- RecipeIngredient: tenant inherited from Recipe
-- ---------------------------------------------------------------------------

ALTER TABLE "RecipeIngredient" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;

UPDATE "RecipeIngredient" ri
SET "hotelId" = rec."hotelId"
FROM "Recipe" rec
WHERE rec."id" = ri."recipeId"
  AND ri."hotelId" IS DISTINCT FROM rec."hotelId";

ALTER TABLE "RecipeIngredient" ALTER COLUMN "hotelId" SET NOT NULL;

CREATE INDEX IF NOT EXISTS "RecipeIngredient_inventoryItemId_hotelId_idx"
  ON "RecipeIngredient"("inventoryItemId", "hotelId");

ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_recipeId_fkey";
ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_inventoryItemId_fkey";
ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_recipeId_hotelId_fkey";
ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_inventoryItemId_hotelId_fkey";
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_recipeId_hotelId_fkey"
  FOREIGN KEY ("recipeId", "hotelId") REFERENCES "Recipe"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_inventoryItemId_hotelId_fkey"
  FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- OrderItem: tenant inherited from Order
-- ---------------------------------------------------------------------------

ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;

UPDATE "OrderItem" oi
SET "hotelId" = o."hotelId"
FROM "Order" o
WHERE o."id" = oi."orderId"
  AND oi."hotelId" IS DISTINCT FROM o."hotelId";

ALTER TABLE "OrderItem" ALTER COLUMN "hotelId" SET NOT NULL;

-- menuItemId is nullable, so this index is only useful for rows that carry one.
CREATE INDEX IF NOT EXISTS "OrderItem_menuItemId_hotelId_idx" ON "OrderItem"("menuItemId", "hotelId");

ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_orderId_fkey";
ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_orderId_hotelId_fkey";
ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_menuItemId_hotelId_fkey";
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_hotelId_fkey"
  FOREIGN KEY ("orderId", "hotelId") REFERENCES "Order"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_menuItemId_hotelId_fkey"
  FOREIGN KEY ("menuItemId", "hotelId") REFERENCES "MenuItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
```

### 20. `20261031120000_add_pricing_engine`

Source: `prisma/migrations/20261031120000_add_pricing_engine/migration.sql` · SHA-256: `27642ce20ea2a605c98a5e80d49ea8bf892087c99875dfc7f6a4383e054b6a91`

```sql
-- Flexible multi-tenant pricing engine.
--
-- Additive only: every statement creates new objects. Nothing existing is
-- dropped, renamed or rewritten, so existing room types, reservations, folios and
-- reports keep their current data and behaviour. Hotels that do not configure the
-- new tables stay on RoomType.baseRate (pricingModel = LEGACY_BASE_RATE).
--
-- Tenant isolation is enforced structurally: every pricing table carries hotelId,
-- references to sibling pricing tables are COMPOSITE (id, hotelId) foreign keys,
-- and uniqueness is scoped per hotel.

-- Enums ---------------------------------------------------------------------
CREATE TYPE "MealPlanPricingBasis" AS ENUM ('PER_PERSON_PER_NIGHT', 'PER_ROOM_PER_NIGHT', 'PER_PERSON_PER_STAY', 'PER_ROOM_PER_STAY');
CREATE TYPE "RateAdjustmentKind" AS ENUM ('SEASONAL', 'WEEKEND');
CREATE TYPE "RateAdjustmentType" AS ENUM ('PERCENT', 'FIXED_PER_NIGHT', 'SET_RATE');
CREATE TYPE "ChildChargeType" AS ENUM ('FIXED_PER_NIGHT', 'PERCENT_OF_ADULT');
CREATE TYPE "TaxBasis" AS ENUM ('PERCENT', 'FIXED');
CREATE TYPE "TaxAppliesTo" AS ENUM ('ROOM', 'MEALS', 'ALL');
CREATE TYPE "TaxChargeBasis" AS ENUM ('PER_NIGHT', 'PER_STAY', 'PER_PERSON_PER_NIGHT');
CREATE TYPE "PricingModel" AS ENUM ('ROOM_TYPE_OCCUPANCY', 'LEGACY_BASE_RATE');

-- Occupancy options ---------------------------------------------------------
CREATE TABLE "OccupancyType" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "minAdults" INTEGER NOT NULL DEFAULT 1,
    "maxAdults" INTEGER NOT NULL DEFAULT 4,
    "maxChildren" INTEGER NOT NULL DEFAULT 0,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OccupancyType_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OccupancyType_id_hotelId_key" ON "OccupancyType"("id", "hotelId");
CREATE UNIQUE INDEX "OccupancyType_hotelId_name_key" ON "OccupancyType"("hotelId", "name");
CREATE INDEX "OccupancyType_hotelId_isActive_idx" ON "OccupancyType"("hotelId", "isActive");

ALTER TABLE "OccupancyType" ADD CONSTRAINT "OccupancyType_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Per-occupancy room rates --------------------------------------------------
CREATE TABLE "RoomTypeOccupancy" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    "occupancyTypeId" TEXT NOT NULL,
    "nightlyRate" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RoomTypeOccupancy_pkey" PRIMARY KEY ("id"),
    -- A rate can never be negative; zero is rejected by the API where a positive
    -- rate is required, but is allowed here for "included" occupancies.
    CONSTRAINT "RoomTypeOccupancy_nightlyRate_nonnegative" CHECK ("nightlyRate" >= 0)
);

CREATE UNIQUE INDEX "RoomTypeOccupancy_roomTypeId_occupancyTypeId_key" ON "RoomTypeOccupancy"("roomTypeId", "occupancyTypeId");
CREATE INDEX "RoomTypeOccupancy_hotelId_roomTypeId_idx" ON "RoomTypeOccupancy"("hotelId", "roomTypeId");
CREATE INDEX "RoomTypeOccupancy_occupancyTypeId_hotelId_idx" ON "RoomTypeOccupancy"("occupancyTypeId", "hotelId");

ALTER TABLE "RoomTypeOccupancy" ADD CONSTRAINT "RoomTypeOccupancy_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoomTypeOccupancy" ADD CONSTRAINT "RoomTypeOccupancy_roomTypeId_hotelId_fkey"
    FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoomTypeOccupancy" ADD CONSTRAINT "RoomTypeOccupancy_occupancyTypeId_hotelId_fkey"
    FOREIGN KEY ("occupancyTypeId", "hotelId") REFERENCES "OccupancyType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Meal plans ----------------------------------------------------------------
CREATE TABLE "MealPlanConfig" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "includedItems" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pricingBasis" "MealPlanPricingBasis" NOT NULL DEFAULT 'PER_PERSON_PER_NIGHT',
    "charge" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MealPlanConfig_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "MealPlanConfig_charge_nonnegative" CHECK ("charge" >= 0),
    CONSTRAINT "MealPlanConfig_effective_dates" CHECK (
        "effectiveFrom" IS NULL OR "effectiveTo" IS NULL OR "effectiveFrom" < "effectiveTo"
    )
);

CREATE UNIQUE INDEX "MealPlanConfig_id_hotelId_key" ON "MealPlanConfig"("id", "hotelId");
CREATE UNIQUE INDEX "MealPlanConfig_hotelId_name_key" ON "MealPlanConfig"("hotelId", "name");
CREATE INDEX "MealPlanConfig_hotelId_isActive_idx" ON "MealPlanConfig"("hotelId", "isActive");

ALTER TABLE "MealPlanConfig" ADD CONSTRAINT "MealPlanConfig_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MealPlanRoomType" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "mealPlanId" TEXT NOT NULL,
    "roomTypeId" TEXT NOT NULL,
    CONSTRAINT "MealPlanRoomType_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MealPlanRoomType_mealPlanId_roomTypeId_key" ON "MealPlanRoomType"("mealPlanId", "roomTypeId");
CREATE INDEX "MealPlanRoomType_hotelId_roomTypeId_idx" ON "MealPlanRoomType"("hotelId", "roomTypeId");

ALTER TABLE "MealPlanRoomType" ADD CONSTRAINT "MealPlanRoomType_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MealPlanRoomType" ADD CONSTRAINT "MealPlanRoomType_mealPlanId_hotelId_fkey"
    FOREIGN KEY ("mealPlanId", "hotelId") REFERENCES "MealPlanConfig"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MealPlanRoomType" ADD CONSTRAINT "MealPlanRoomType_roomTypeId_hotelId_fkey"
    FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seasonal / weekend adjustments -------------------------------------------
CREATE TABLE "RateAdjustment" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "roomTypeId" TEXT,
    "name" TEXT NOT NULL,
    "kind" "RateAdjustmentKind" NOT NULL,
    "adjustmentType" "RateAdjustmentType" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "daysOfWeek" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RateAdjustment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RateAdjustment_date_range" CHECK (
        "startDate" IS NULL OR "endDate" IS NULL OR "startDate" <= "endDate"
    ),
    CONSTRAINT "RateAdjustment_days_of_week" CHECK (
        "daysOfWeek" <@ ARRAY[0,1,2,3,4,5,6]::INTEGER[]
    )
);

CREATE UNIQUE INDEX "RateAdjustment_id_hotelId_key" ON "RateAdjustment"("id", "hotelId");
CREATE INDEX "RateAdjustment_hotelId_kind_isActive_idx" ON "RateAdjustment"("hotelId", "kind", "isActive");
CREATE INDEX "RateAdjustment_hotelId_roomTypeId_idx" ON "RateAdjustment"("hotelId", "roomTypeId");

ALTER TABLE "RateAdjustment" ADD CONSTRAINT "RateAdjustment_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RateAdjustment" ADD CONSTRAINT "RateAdjustment_roomTypeId_hotelId_fkey"
    FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Extra beds ----------------------------------------------------------------
CREATE TABLE "ExtraBedRule" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "roomTypeId" TEXT,
    "name" TEXT NOT NULL,
    "nightlyRate" DECIMAL(10,2) NOT NULL,
    "childRate" DECIMAL(10,2),
    "maxPerRoom" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExtraBedRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ExtraBedRule_nightlyRate_nonnegative" CHECK ("nightlyRate" >= 0),
    CONSTRAINT "ExtraBedRule_maxPerRoom_positive" CHECK ("maxPerRoom" > 0)
);

CREATE UNIQUE INDEX "ExtraBedRule_id_hotelId_key" ON "ExtraBedRule"("id", "hotelId");
CREATE INDEX "ExtraBedRule_hotelId_isActive_idx" ON "ExtraBedRule"("hotelId", "isActive");

ALTER TABLE "ExtraBedRule" ADD CONSTRAINT "ExtraBedRule_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraBedRule" ADD CONSTRAINT "ExtraBedRule_roomTypeId_hotelId_fkey"
    FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Child pricing -------------------------------------------------------------
CREATE TABLE "ChildPricingRule" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minAge" INTEGER NOT NULL DEFAULT 0,
    "maxAge" INTEGER NOT NULL DEFAULT 12,
    "chargeType" "ChildChargeType" NOT NULL DEFAULT 'FIXED_PER_NIGHT',
    "amount" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ChildPricingRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ChildPricingRule_age_band" CHECK ("minAge" >= 0 AND "maxAge" >= "minAge"),
    CONSTRAINT "ChildPricingRule_amount_nonnegative" CHECK ("amount" >= 0)
);

CREATE UNIQUE INDEX "ChildPricingRule_id_hotelId_key" ON "ChildPricingRule"("id", "hotelId");
CREATE INDEX "ChildPricingRule_hotelId_isActive_idx" ON "ChildPricingRule"("hotelId", "isActive");

ALTER TABLE "ChildPricingRule" ADD CONSTRAINT "ChildPricingRule_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Taxes and service charges ------------------------------------------------
CREATE TABLE "TaxRule" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "basis" "TaxBasis" NOT NULL DEFAULT 'PERCENT',
    "amount" DECIMAL(10,2) NOT NULL,
    "appliesTo" "TaxAppliesTo" NOT NULL DEFAULT 'ALL',
    "chargeBasis" "TaxChargeBasis" NOT NULL DEFAULT 'PER_STAY',
    "isInclusive" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TaxRule_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TaxRule_amount_nonnegative" CHECK ("amount" >= 0)
);

CREATE UNIQUE INDEX "TaxRule_id_hotelId_key" ON "TaxRule"("id", "hotelId");
CREATE INDEX "TaxRule_hotelId_isActive_idx" ON "TaxRule"("hotelId", "isActive");

ALTER TABLE "TaxRule" ADD CONSTRAINT "TaxRule_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Feature switches ----------------------------------------------------------
CREATE TABLE "HotelPricingSettings" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "pricingModel" "PricingModel" NOT NULL DEFAULT 'LEGACY_BASE_RATE',
    "useOccupancyRates" BOOLEAN NOT NULL DEFAULT false,
    "useMealPlans" BOOLEAN NOT NULL DEFAULT false,
    "useSeasonalPricing" BOOLEAN NOT NULL DEFAULT false,
    "useWeekendPricing" BOOLEAN NOT NULL DEFAULT false,
    "useChildPricing" BOOLEAN NOT NULL DEFAULT false,
    "useExtraBeds" BOOLEAN NOT NULL DEFAULT false,
    "useTaxes" BOOLEAN NOT NULL DEFAULT false,
    "pricesIncludeTax" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HotelPricingSettings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HotelPricingSettings_hotelId_key" ON "HotelPricingSettings"("hotelId");

ALTER TABLE "HotelPricingSettings" ADD CONSTRAINT "HotelPricingSettings_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Reservation price snapshots ----------------------------------------------
CREATE TABLE "ReservationPriceSnapshot" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "pricingModel" "PricingModel" NOT NULL,
    "currency" TEXT NOT NULL,
    "occupancyName" TEXT,
    "mealPlanName" TEXT,
    "mealPlanBasis" "MealPlanPricingBasis",
    "nightlyRate" DECIMAL(10,2) NOT NULL,
    "nights" INTEGER NOT NULL,
    "adults" INTEGER NOT NULL DEFAULT 1,
    "children" INTEGER NOT NULL DEFAULT 0,
    "extraBeds" INTEGER NOT NULL DEFAULT 0,
    "roomTotal" DECIMAL(10,2) NOT NULL,
    "mealsTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "extrasTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "adjustmentsTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "discountTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "taxTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "grandTotal" DECIMAL(10,2) NOT NULL,
    "breakdown" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReservationPriceSnapshot_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ReservationPriceSnapshot_nights_positive" CHECK ("nights" > 0),
    CONSTRAINT "ReservationPriceSnapshot_grandTotal_nonnegative" CHECK ("grandTotal" >= 0)
);

CREATE UNIQUE INDEX "ReservationPriceSnapshot_reservationId_key" ON "ReservationPriceSnapshot"("reservationId");
CREATE UNIQUE INDEX "ReservationPriceSnapshot_reservationId_hotelId_key" ON "ReservationPriceSnapshot"("reservationId", "hotelId");
CREATE INDEX "ReservationPriceSnapshot_hotelId_createdAt_idx" ON "ReservationPriceSnapshot"("hotelId", "createdAt");

ALTER TABLE "ReservationPriceSnapshot" ADD CONSTRAINT "ReservationPriceSnapshot_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReservationPriceSnapshot" ADD CONSTRAINT "ReservationPriceSnapshot_reservationId_hotelId_fkey"
    FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ReservationPriceChange" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "previousTotal" DECIMAL(10,2) NOT NULL,
    "newTotal" DECIMAL(10,2) NOT NULL,
    "reason" TEXT,
    "breakdown" JSONB NOT NULL,
    "changedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReservationPriceChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReservationPriceChange_hotelId_reservationId_createdAt_idx" ON "ReservationPriceChange"("hotelId", "reservationId", "createdAt");

ALTER TABLE "ReservationPriceChange" ADD CONSTRAINT "ReservationPriceChange_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReservationPriceChange" ADD CONSTRAINT "ReservationPriceChange_reservationId_hotelId_fkey"
    FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
```

### 21. `20261031160000_price_version_history`

Source: `prisma/migrations/20261031160000_price_version_history/migration.sql` · SHA-256: `405f03934214c00f2f57b7cc88ac95d27856bd4a2bd5db9ab819e624d0214d47`

```sql
-- Pricing version history and financial-record retention.
--
-- Additive and safe for existing data:
--   * existing snapshots become version 1 (the original agreement),
--   * existing price changes keep their totals and get null version links,
--   * no row is rewritten and no column is dropped.
--
-- It also makes the evidence durable:
--   * snapshots are append-only (a trigger rejects UPDATE),
--   * pricing rows are never removed by cascading from a reservation or a hotel
--     (RESTRICT instead of CASCADE), so removing a reservation or a hotel cannot
--     silently erase what a guest was charged.

-- 1. Versioned snapshots -----------------------------------------------------
ALTER TABLE "ReservationPriceSnapshot"
    ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "ReservationPriceSnapshot"
    ADD CONSTRAINT "ReservationPriceSnapshot_version_positive" CHECK ("version" >= 1);

-- The old "one snapshot per reservation" uniqueness is what made repricing
-- destructive; versions replace it.
DROP INDEX IF EXISTS "ReservationPriceSnapshot_reservationId_key";
DROP INDEX IF EXISTS "ReservationPriceSnapshot_reservationId_hotelId_key";

CREATE UNIQUE INDEX "ReservationPriceSnapshot_reservationId_version_key"
    ON "ReservationPriceSnapshot"("reservationId", "version");

CREATE INDEX "ReservationPriceSnapshot_reservationId_version_idx"
    ON "ReservationPriceSnapshot"("reservationId", "version" DESC);

-- 2. Link each price change to the versions it moved between ------------------
ALTER TABLE "ReservationPriceChange"
    ADD COLUMN "previousVersion" INTEGER,
    ADD COLUMN "newVersion" INTEGER;

-- 3. Retention: no cascading deletion of financial evidence -------------------
ALTER TABLE "ReservationPriceSnapshot"
    DROP CONSTRAINT IF EXISTS "ReservationPriceSnapshot_reservationId_hotelId_fkey";
ALTER TABLE "ReservationPriceSnapshot"
    ADD CONSTRAINT "ReservationPriceSnapshot_reservationId_hotelId_fkey"
    FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReservationPriceSnapshot"
    DROP CONSTRAINT IF EXISTS "ReservationPriceSnapshot_hotelId_fkey";
ALTER TABLE "ReservationPriceSnapshot"
    ADD CONSTRAINT "ReservationPriceSnapshot_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReservationPriceChange"
    DROP CONSTRAINT IF EXISTS "ReservationPriceChange_reservationId_hotelId_fkey";
ALTER TABLE "ReservationPriceChange"
    ADD CONSTRAINT "ReservationPriceChange_reservationId_hotelId_fkey"
    FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReservationPriceChange"
    DROP CONSTRAINT IF EXISTS "ReservationPriceChange_hotelId_fkey";
ALTER TABLE "ReservationPriceChange"
    ADD CONSTRAINT "ReservationPriceChange_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4. Immutability: an agreed price version is written once and never updated --
CREATE OR REPLACE FUNCTION "ReservationPriceSnapshot_immutable"()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION
        'ReservationPriceSnapshot rows are immutable: append a new version instead of updating version %',
        OLD."version"
        USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "ReservationPriceSnapshot_immutable" ON "ReservationPriceSnapshot";
CREATE TRIGGER "ReservationPriceSnapshot_immutable"
    BEFORE UPDATE ON "ReservationPriceSnapshot"
    FOR EACH ROW EXECUTE FUNCTION "ReservationPriceSnapshot_immutable"();
```

### 22. `20261101120000_add_reservation_extension_history`

Source: `prisma/migrations/20261101120000_add_reservation_extension_history/migration.sql` · SHA-256: `ab6f0e295a99a3ff0b8fa4ae87f69913ea42f3215593b43845761a69717d6296`

```sql
-- Auditable stay extensions.
--
-- Why a dedicated table instead of reusing "ReservationPriceChange":
--   ReservationPriceChange means "the price of the same stay was re-agreed",
--   with a previousTotal/newTotal for the whole booking and a version bump of
--   the frozen snapshot. An extension does not re-agree the stay: it leaves the
--   original agreement (snapshot version 1..N) untouched and adds a bounded
--   number of extra nights at an explicitly agreed rate. Recording that as a
--   price change would give the folio, the snapshot and the change row three
--   different stories, and would make the pricing history claim a reprice that
--   never happened. Extensions therefore get their own append-only row.
--
-- Additive and safe for existing data:
--   * one new table, no column is added to, rewritten in, or dropped from any
--     existing table;
--   * existing reservations simply have no extension rows;
--   * financial evidence is protected like the pricing rows: neither the
--     reservation nor the hotel can be deleted while an extension exists.

CREATE TABLE "ReservationExtension" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "previousCheckOut" TIMESTAMP(3) NOT NULL,
    "newCheckOut" TIMESTAMP(3) NOT NULL,
    "additionalNights" INTEGER NOT NULL,
    "nightlyRate" DECIMAL(10,2) NOT NULL,
    "additionalCharge" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL,
    "rooms" JSONB NOT NULL,
    "folioId" TEXT NOT NULL,
    "folioItemIds" JSONB NOT NULL,
    "priceVersion" INTEGER,
    "note" TEXT,
    "approvedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReservationExtension_pkey" PRIMARY KEY ("id")
);

-- Shape guards: an extension must move the checkout forward by at least one
-- night and must describe a non-negative charge.
ALTER TABLE "ReservationExtension"
    ADD CONSTRAINT "ReservationExtension_nights_positive" CHECK ("additionalNights" >= 1),
    ADD CONSTRAINT "ReservationExtension_checkout_moves_forward" CHECK ("newCheckOut" > "previousCheckOut"),
    ADD CONSTRAINT "ReservationExtension_charge_non_negative" CHECK ("additionalCharge" >= 0),
    ADD CONSTRAINT "ReservationExtension_rate_non_negative" CHECK ("nightlyRate" >= 0);

-- A repeated or concurrent request that starts from the same checkout moment
-- can only be recorded once, so the same nights cannot be charged twice.
CREATE UNIQUE INDEX "ReservationExtension_reservationId_previousCheckOut_key"
    ON "ReservationExtension"("reservationId", "previousCheckOut");

CREATE INDEX "ReservationExtension_hotelId_reservationId_createdAt_idx"
    ON "ReservationExtension"("hotelId", "reservationId", "createdAt");

CREATE INDEX "ReservationExtension_hotelId_createdAt_idx"
    ON "ReservationExtension"("hotelId", "createdAt");

-- Tenant-scoped parents. RESTRICT (the PostgreSQL default for NO ACTION is
-- weaker in intent, so it is stated explicitly): deleting a hotel or a
-- reservation can never cascade away what a guest was charged for their
-- extension.
ALTER TABLE "ReservationExtension"
    ADD CONSTRAINT "ReservationExtension_hotelId_fkey"
    FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReservationExtension"
    ADD CONSTRAINT "ReservationExtension_reservationId_hotelId_fkey"
    FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ReservationExtension"
    ADD CONSTRAINT "ReservationExtension_approvedById_fkey"
    FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Child-side index for the (reservationId, hotelId) composite foreign key.
CREATE INDEX "ReservationExtension_reservationId_hotelId_idx"
    ON "ReservationExtension"("reservationId", "hotelId");
```

### 23. `20261104120000_inventory_request_ledger`

Source: `prisma/migrations/20261104120000_inventory_request_ledger/migration.sql` · SHA-256: `7999f587961e2e93ffbb5c5844589596794eaa73f384c20d13189760813fae62`

```sql
-- Additive replay ledger. Existing stock and transaction history is untouched.
CREATE TABLE "InventoryRequest" (
    "id" TEXT NOT NULL,
    "hotelId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "response" JSONB NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InventoryRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InventoryRequest_hotelId_operation_requestKey_key" ON "InventoryRequest"("hotelId", "operation", "requestKey");
ALTER TABLE "InventoryRequest" ADD CONSTRAINT "InventoryRequest_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Monotonic stocktake version, initialized without changing existing balances.
ALTER TABLE "InventoryItem" ADD COLUMN "stockVersion" INTEGER NOT NULL DEFAULT 0;
```

### 24. `20261107120000_auth_rate_limit`

Source: `prisma/migrations/20261107120000_auth_rate_limit/migration.sql` · SHA-256: `dc24bc2f9a5833a8511936e9869b3b0c3728f027e9d94da3f44d9ed60dd3afcd`

```sql
-- Shared, atomic fixed-window counters for authentication abuse prevention.
CREATE TABLE "AuthRateLimitBucket" (
    "key" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "AuthRateLimitBucket_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "AuthRateLimitBucket_expiresAt_idx" ON "AuthRateLimitBucket"("expiresAt");
```

### 25. `20261108120000_universal_meal_pricing`

Source: `prisma/migrations/20261108120000_universal_meal_pricing/migration.sql` · SHA-256: `c855fc562af5a30ce892f734a6686796ce0b57cfb53b7c777e92e8a065711ce7`

```sql
-- Additive foundation only; existing pricing remains authoritative.
CREATE TYPE "MealPlanCode" AS ENUM ('ROOM_ONLY', 'BED_BREAKFAST', 'HALF_BOARD', 'FULL_BOARD', 'ALL_INCLUSIVE');

ALTER TABLE "RoomType"
  ADD COLUMN "maxAdults" INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN "maxChildren" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "extraAdultFee" DECIMAL(10,2) NOT NULL DEFAULT 0;
-- Preserve each existing type's adult capacity; legacy capacity remains unchanged.
UPDATE "RoomType" SET "maxAdults" = "capacity";

CREATE TABLE "HotelMealPricing" (
  "id" TEXT NOT NULL,
  "hotelId" TEXT NOT NULL,
  "mealPlan" "MealPlanCode" NOT NULL,
  "adultSurcharge" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "childSurcharge" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "HotelMealPricing_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HotelMealPricing_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HotelMealPricing_nonnegative" CHECK ("adultSurcharge" >= 0 AND "childSurcharge" >= 0)
);
CREATE UNIQUE INDEX "HotelMealPricing_hotelId_mealPlan_key" ON "HotelMealPricing"("hotelId", "mealPlan");
```

### 26. `20261109120000_modular_pricing_opt_in`

Source: `prisma/migrations/20261109120000_modular_pricing_opt_in/migration.sql` · SHA-256: `153c6dfa8c4d57dd43df8d4aff62ef9f20ca85a5fb87e800168079672aadca7d`

```sql
-- Existing hotels remain on their current pricing model; existing price snapshots
-- are unchanged. This flag is not exposed until modular integration is ready.
ALTER TABLE "Hotel" ADD COLUMN "useModularPricing" BOOLEAN NOT NULL DEFAULT false;
```

### 27. `20261110120000_modular_pricing_snapshot`

Source: `prisma/migrations/20261110120000_modular_pricing_snapshot/migration.sql` · SHA-256: `944a8414906272413824cff3bbf25b44f13f0962acfa9f53743de0e2c0b25fce`

```sql
-- Distinguish new modular price snapshots from legacy snapshots.
ALTER TYPE "PricingModel" ADD VALUE 'MODULAR_PRICING';
```

### 28. `20261111120000_hotel_branding_logo_url`

Source: `prisma/migrations/20261111120000_hotel_branding_logo_url/migration.sql` · SHA-256: `7250f642ba0dac807d49cc5e3cdf52044bce711326049b4ecd7369c25585ed91`

```sql
-- Keep the legacy logo column and copy existing values without altering them.
ALTER TABLE "Hotel" ADD COLUMN "logoUrl" TEXT;
UPDATE "Hotel" SET "logoUrl" = "logo" WHERE "logo" IS NOT NULL;
```

### 29. `20261112120000_custom_rate_rules`

Source: `prisma/migrations/20261112120000_custom_rate_rules/migration.sql` · SHA-256: `b3ef5e3143d37024dad9374664537f7ba4189892ae370341eab14e79b175c4aa`

```sql
-- These rules are opt-in and do not change pricing for existing properties.
ALTER TABLE "Hotel" ADD COLUMN "useCustomRateRules" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "MealPlanRate" (
  "id" TEXT NOT NULL, "hotelId" TEXT NOT NULL, "code" TEXT NOT NULL,
  "name" TEXT NOT NULL, "pricePerNight" DOUBLE PRECISION NOT NULL,
  "perGuest" BOOLEAN NOT NULL DEFAULT true, "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MealPlanRate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MealPlanRate_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "MealPlanRate_price_check" CHECK ("pricePerNight" >= 0 AND "pricePerNight" <= 99999999.99)
);
CREATE UNIQUE INDEX "MealPlanRate_hotelId_code_key" ON "MealPlanRate"("hotelId", "code");
CREATE INDEX "MealPlanRate_hotelId_isActive_idx" ON "MealPlanRate"("hotelId", "isActive");
CREATE TABLE "OccupancyRateRule" (
  "id" TEXT NOT NULL, "hotelId" TEXT NOT NULL, "occupancyType" TEXT NOT NULL, "label" TEXT NOT NULL,
  "includedAdults" INTEGER NOT NULL, "surchargeAmount" DOUBLE PRECISION NOT NULL, "extraAdultRate" DOUBLE PRECISION NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OccupancyRateRule_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OccupancyRateRule_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OccupancyRateRule_includedAdults_check" CHECK ("includedAdults" >= 1),
  CONSTRAINT "OccupancyRateRule_amounts_check" CHECK ("surchargeAmount" >= 0 AND "surchargeAmount" <= 99999999.99 AND "extraAdultRate" >= 0 AND "extraAdultRate" <= 99999999.99)
);
CREATE UNIQUE INDEX "OccupancyRateRule_hotelId_occupancyType_key" ON "OccupancyRateRule"("hotelId", "occupancyType");
CREATE INDEX "OccupancyRateRule_hotelId_isActive_idx" ON "OccupancyRateRule"("hotelId", "isActive");

-- Snapshots identify this formula so unsupported repricing and extensions fail closed.
ALTER TYPE "PricingModel" ADD VALUE 'CUSTOM_RATE_RULES';
```

### 30. `20261113120000_unique_manual_subscription_payment_reference`

Source: `prisma/migrations/20261113120000_unique_manual_subscription_payment_reference/migration.sql` · SHA-256: `4ce3e0a16a2c9a0da3c227ec141b65cfc6f3b85e977b0d9b45f4e2c050e08460`

```sql
-- Review existing manual payment logs for duplicate normalized references before
-- deployment. Duplicate rows intentionally cause this migration to fail closed.
-- This constraint complements, rather than replaces, the transaction-level lock.
CREATE UNIQUE INDEX "AuditLog_manual_payment_reference_unique"
ON "AuditLog" (UPPER(BTRIM("metadata"->>'referenceCode')))
WHERE "action" = 'PLATFORM_MANUAL_PAYMENT_ACTIVATED'
  AND "entity" = 'Subscription'
  AND "metadata"->>'referenceCode' IS NOT NULL;

-- AuditLog remains mutable. Strict append-only audit protection also requires a
-- carefully reviewed UPDATE/DELETE-rejecting trigger and restricted database
-- privileges; that separate operational policy is not installed by this index.
```

### 31. `20261114120000_repair_pricing_check_constraints`

Source: `prisma/migrations/20261114120000_repair_pricing_check_constraints/migration.sql` · SHA-256: `45cb6263881b2be2841df81e64735a97642fd9418e2c8296bb93fff472a52c91`

```sql
-- Add only the pricing checks missing from older adopted databases. Fresh
-- databases already have these constraints from the original migrations.
-- One DO statement makes this repair atomic even if a later check fails.
-- Adding a validated check scans the table and takes an ACCESS EXCLUSIVE lock;
-- schedule a reviewed deployment window and ensure a verified backup first.
DO $repair$
DECLARE
  expected RECORD;
  existing RECORD;
BEGIN
  LOCK TABLE public."HotelMealPricing", public."MealPlanRate", public."OccupancyRateRule" IN ACCESS EXCLUSIVE MODE;

  FOR expected IN
    SELECT * FROM (VALUES
      ('HotelMealPricing', 'HotelMealPricing_nonnegative',
       $def$CHECK ((("adultSurcharge" >= (0)::numeric) AND ("childSurcharge" >= (0)::numeric)))$def$,
       $expr$CHECK ("adultSurcharge" >= 0 AND "childSurcharge" >= 0)$expr$),
      ('MealPlanRate', 'MealPlanRate_price_check',
       $def$CHECK ((("pricePerNight" >= (0)::double precision) AND ("pricePerNight" <= (99999999.99)::double precision)))$def$,
       $expr$CHECK ("pricePerNight" >= 0 AND "pricePerNight" <= 99999999.99)$expr$),
      ('OccupancyRateRule', 'OccupancyRateRule_includedAdults_check',
       $def$CHECK (("includedAdults" >= 1))$def$,
       $expr$CHECK ("includedAdults" >= 1)$expr$),
      ('OccupancyRateRule', 'OccupancyRateRule_amounts_check',
       $def$CHECK ((("surchargeAmount" >= (0)::double precision) AND ("surchargeAmount" <= (99999999.99)::double precision) AND ("extraAdultRate" >= (0)::double precision) AND ("extraAdultRate" <= (99999999.99)::double precision)))$def$,
       $expr$CHECK ("surchargeAmount" >= 0 AND "surchargeAmount" <= 99999999.99 AND "extraAdultRate" >= 0 AND "extraAdultRate" <= 99999999.99)$expr$)
    ) AS specs(table_name, constraint_name, canonical_definition, create_expression)
  LOOP
    SELECT c.contype, c.convalidated, c.connoinherit, pg_get_constraintdef(c.oid) AS definition
      INTO existing
    FROM pg_constraint AS c
    JOIN pg_class AS t ON t.oid = c.conrelid
    JOIN pg_namespace AS n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND t.relname = expected.table_name AND c.conname = expected.constraint_name;

    IF FOUND THEN
      IF existing.contype <> 'c' OR NOT existing.convalidated OR existing.connoinherit
         OR existing.definition <> expected.canonical_definition THEN
        RAISE EXCEPTION 'Constraint %.% exists with a different or unvalidated definition; review schema drift before repair',
          expected.table_name, expected.constraint_name;
      END IF;
    ELSE
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I %s',
        expected.table_name, expected.constraint_name, expected.create_expression);
    END IF;
  END LOOP;
END
$repair$;
```

### 32. `20261115120000_append_only_audit_log`

Source: `prisma/migrations/20261115120000_append_only_audit_log/migration.sql` · SHA-256: `ab52d7bbf7cad416cd2e9d66406b9a4fe5d431b8c0092b98223e29edab9549f7`

```sql
-- Protect audit history from ordinary DML. This is defense in depth: table
-- owners / privileged administrators can remove these protections. A separate
-- non-owner runtime role and independently protected audit export are required.
-- Block deletion or ID changes of linked hotels/users rather than cascading
-- changes into audit history. Review retention and privacy requirements before
-- using with real data. This statement is atomic and acquires strong locks.
DO $migration$
DECLARE
  fk RECORD;
  actual RECORD;
BEGIN
  LOCK TABLE public."Hotel", public."User", public."AuditLog" IN ACCESS EXCLUSIVE MODE;

  FOR fk IN SELECT * FROM (VALUES
    ('AuditLog_hotelId_fkey', 'FOREIGN KEY ("hotelId") REFERENCES "Hotel"(id) ON UPDATE CASCADE ON DELETE CASCADE', 'hotelId', 'Hotel'),
    ('AuditLog_userId_fkey', 'FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL', 'userId', 'User')
  ) AS expected(name, definition, column_name, parent_table)
  LOOP
    SELECT c.contype, c.convalidated, pg_get_constraintdef(c.oid) AS definition INTO actual
    FROM pg_constraint c WHERE c.conrelid = 'public."AuditLog"'::regclass AND c.conname = fk.name;
    IF NOT FOUND OR actual.contype <> 'f' OR NOT actual.convalidated OR actual.definition <> fk.definition THEN
      RAISE EXCEPTION 'Audit foreign key % is missing or differs from the expected validated definition; review schema drift', fk.name;
    END IF;
  END LOOP;

  IF to_regprocedure('public.reject_audit_log_mutation()') IS NOT NULL OR EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = 'public."AuditLog"'::regclass
      AND tgname IN ('AuditLog_reject_mutation', 'AuditLog_reject_truncate')
  ) THEN
    RAISE EXCEPTION 'Audit protection function or trigger already exists; review schema drift';
  END IF;

  FOR fk IN SELECT * FROM (VALUES
    ('AuditLog_hotelId_fkey', 'hotelId', 'Hotel'),
    ('AuditLog_userId_fkey', 'userId', 'User')
  ) AS expected(name, column_name, parent_table)
  LOOP
    EXECUTE format('ALTER TABLE public."AuditLog" DROP CONSTRAINT %I', fk.name);
    EXECUTE format('ALTER TABLE public."AuditLog" ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON UPDATE RESTRICT ON DELETE RESTRICT', fk.name, fk.column_name, fk.parent_table);
  END LOOP;

  EXECUTE $function$
    CREATE FUNCTION public.reject_audit_log_mutation() RETURNS trigger
    LANGUAGE plpgsql AS $body$
    BEGIN
      RAISE EXCEPTION 'AuditLog is append-only; updates, deletes and truncation are not permitted' USING ERRCODE = '55000';
    END
    $body$
  $function$;
  EXECUTE 'CREATE TRIGGER "AuditLog_reject_mutation" BEFORE UPDATE OR DELETE ON public."AuditLog" FOR EACH ROW EXECUTE FUNCTION public.reject_audit_log_mutation()';
  EXECUTE 'CREATE TRIGGER "AuditLog_reject_truncate" BEFORE TRUNCATE ON public."AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION public.reject_audit_log_mutation()';
END
$migration$;
```

### 33. `20261116120000_payment_reference_reversals`

Source: `prisma/migrations/20261116120000_payment_reference_reversals/migration.sql` · SHA-256: `52fbef7758bdf7e456b46ba7578bad15e1eb332aa9c8400a4fab25ca7458b527`

```sql
-- Additive only: retain original amounts, statuses and references, including
-- historic duplicate references. Duplicate groups remain unnormalised for review.
ALTER TABLE "Payment" ADD COLUMN "normalizedReference" TEXT;
ALTER TABLE "Payment" ADD COLUMN "reversalOfId" TEXT;
ALTER TABLE "Payment" ADD COLUMN "reversalReason" TEXT;

WITH unique_references AS (
  SELECT "hotelId", NULLIF(translate(translate(reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') AS normalized
  FROM "Payment"
  WHERE NULLIF(translate(translate(reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') IS NOT NULL
  GROUP BY "hotelId", NULLIF(translate(translate(reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '')
  HAVING count(*) = 1
)
UPDATE "Payment" p SET "normalizedReference" = u.normalized
FROM unique_references u
WHERE p."hotelId" = u."hotelId" AND NULLIF(translate(translate(p.reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') = u.normalized;

CREATE UNIQUE INDEX "Payment_hotel_normalized_reference_unique"
  ON "Payment" ("hotelId", "normalizedReference") WHERE "normalizedReference" IS NOT NULL;
CREATE UNIQUE INDEX "Payment_reversalOfId_key" ON "Payment" ("reversalOfId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reversal_original_fkey"
  FOREIGN KEY ("reversalOfId", "hotelId") REFERENCES "Payment" (id, "hotelId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- The application lock coordinates new business writes. This trigger covers
-- every database writer and refuses a new use of an unresolved legacy duplicate.
-- The unique index arbitrates concurrent new references.
CREATE FUNCTION "payment_reference_normalize"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."normalizedReference" := NULLIF(translate(translate(NEW.reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '');
  IF NEW."normalizedReference" IS NOT NULL AND EXISTS (
    SELECT 1 FROM "Payment" p WHERE p."hotelId" = NEW."hotelId"
      AND p."normalizedReference" IS NULL
      AND NULLIF(translate(translate(p.reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') = NEW."normalizedReference"
      AND p.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'Payment reference is already used by this hotel'
      USING ERRCODE = '23505', CONSTRAINT = 'Payment_hotel_normalized_reference_unique';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "Payment_reference_normalize" BEFORE INSERT OR UPDATE
  ON "Payment" FOR EACH ROW EXECUTE FUNCTION "payment_reference_normalize"();
```

