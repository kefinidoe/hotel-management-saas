# Phase 1.6A — Stage 1B independent migration evidence audit

## Scope, method and limits

Source commit: `f5b1593c77ec5eb5cb53daa3fe01d610ea6602d2`; audit is of the **working tree**, not solely that commit. No database was contacted, no migration/baseline run, and no application, migration, schema, test, configuration or tooling file was modified. This is a static source audit, not runtime certification or adoption approval. The original inventory is untrusted: comparison uses the actual files, working-tree release manifest, SQL source and current ledger predicates. The source evidence below independently reproduces all SQL with line numbers; it is not an assertion that every individual catalog predicate has been proven or exhaustively mapped.

**Finding count method:** exactly one primary, mutually exclusive finding per migration, classified against its *matrix summary and existing probe mapping*, not the verbatim appendix. A summary can be INCOMPLETE despite its appendix containing the omitted SQL. CONFIRMED means the specifically described claim is supported by SQL, not that all effects or runtime behavior are certified. INCORRECT means a material misleading statement; UNVERIFIABLE means a claimed outcome cannot be established by SQL; AMBIGUOUS means histories can share a schema. These counts are not counts of individual SQL effects or independent defects.

Primary findings: **15 CONFIRMED, 13 INCOMPLETE, 1 INCORRECT, 1 UNVERIFIABLE, 3 AMBIGUOUS** (33 total). Findings within one migration can also have other qualities; primary labels are not a completeness proof.

## Source set and hashes

Enumerated all immediate directories under `prisma/migrations`, sorted by name, and read each `migration.sql`; exactly 33. Raw-byte SHA-256 and exact decoded SQL appendix transcriptions agree with the inventory and `prisma/migration-release-manifest.json`, including order. No missing, extra, reordered, renamed or hash-changed files **relative to those two working-tree lists**. Rename detection beyond these lists cannot be inferred. `migration_lock.toml` contains only `provider = "postgresql"`; it is not a migration manifest and cannot establish names, order or checksums. The separately tracked release manifest is modified in the working tree: HEAD has 30 SQL files; #31–#33 are pre-existing untracked files and their manifest entries are working-tree additions. Their inclusion and provenance are not certified by the base commit. The first 30 SQL bytes match HEAD.

| # | Directory (`prisma/migrations/<directory>/migration.sql`) | SHA-256 | HEAD |
|---:|---|---|---|
| 1 | `20260915161717_init` | `286afd77a3e2fb51e4a862c5d44a94687a86e937382e240b2e5b2c44e28a78fd` | same |
| 2 | `20260919202946_add_guest_archive` | `806e603f747aaef94f75643073c81195c5f11a0972a87b5c9df031364fc30e3f` | same |
| 3 | `20260920051027_add_inventory_recipes_purchases_wastage` | `a9821a002cced08b6dd012130e68e6a8cef2c666b6a27f63794ac049d92e4706` | same |
| 4 | `20260927141709_add_inventory_item_active` | `bb41e3c113f8688815a4bb1f8f0a5a7f08f5cca55978e3dc19084c61b0d6d4c9` | same |
| 5 | `20260929182000_add_room_is_twin` | `0389ac85a87eaad02560de75dfd4a6158ce5cdd1d5b362f151d26fb2119125ff` | same |
| 6 | `20261001120000_add_wastage_accountability` | `b3656e3152670ff778c498f4f1dcdf2a1511fde858e68a04cb518f3db47412f7` | same |
| 7 | `20261001140000_normalize_restaurant_menu_categories` | `c674e4ca534d5448ec1228cb9a6c0a4174e83c9cd23818534ebbf3284716744e` | same |
| 8 | `20261001160000_add_dashboard_query_indexes` | `fa0d4ae5ab7232e70181e0b960147dc53aa2523a172389f7a5fd76ed92cad576` | same |
| 9 | `20261001180000_add_room_active_status` | `4160536ebf785d59fd8ab03cdc855d1a0eeba07bdf45e44ce1b7367c275c65f1` | same |
| 10 | `20261002090000_remove_room_is_twin` | `0706ad6e45a010c35c816b501a4f4fa572fa0922ae27c3b14677922086239019` | same |
| 11 | `20261002090100_add_half_board_meal_plan` | `d0b63ca8bbb9407a10aa0c7a9252791c9d491c7f29085bfa096b65c9be6386f9` | same |
| 12 | `20261002090200_add_half_board_tariffs` | `8b53d7bdbb230b8e89ea4c0465ae16dad7a19741858db9f66aae9b3ab0fb4f46` | same |
| 13 | `20261008123000_multi_tenant_saas_init` | `1699ad5263e6870210b92292bfde03aa10fb173f3ca4d39a59036a00f602663a` | same |
| 14 | `20261012063000_add_payment_idempotency_key` | `2683be13a89c9a8c0b4d2b238246a35ff7c5e9c66371943aa8f29168c1603b46` | same |
| 15 | `20261014020000_add_payment_request_fingerprint` | `1f30e7497b0eabec94f1d8c9433a4bc2f7ff839d155e52f89ca3d74dae48c164` | same |
| 16 | `20261019000000_add_saas_subscription` | `3735b733c5c6a4698deec0a383ad8f1f8ef364c4e0498bdd1bb9e420496a7d02` | same |
| 17 | `20261027100000_add_membership_department` | `55f96198ca2c6ac796f5c8b994df6cdf792b7f093d20d8e8451a7a43c72845fa` | same |
| 18 | `20261029120000_add_pos_charge_to_room_idempotency` | `9def0c0754c81f821ac6842ae33eda8153c1473c0c564aa3098c97c0b9dd377e` | same |
| 19 | `20261029130000_add_tenant_composite_join_fks` | `f2c5e918f612eb6ce7e5a1aaa12315821ef5f881ffb3c64dc77b472806abfab8` | same |
| 20 | `20261031120000_add_pricing_engine` | `27642ce20ea2a605c98a5e80d49ea8bf892087c99875dfc7f6a4383e054b6a91` | same |
| 21 | `20261031160000_price_version_history` | `405f03934214c00f2f57b7cc88ac95d27856bd4a2bd5db9ab819e624d0214d47` | same |
| 22 | `20261101120000_add_reservation_extension_history` | `ab6f0e295a99a3ff0b8fa4ae87f69913ea42f3215593b43845761a69717d6296` | same |
| 23 | `20261104120000_inventory_request_ledger` | `7999f587961e2e93ffbb5c5844589596794eaa73f384c20d13189760813fae62` | same |
| 24 | `20261107120000_auth_rate_limit` | `dc24bc2f9a5833a8511936e9869b3b0c3728f027e9d94da3f44d9ed60dd3afcd` | same |
| 25 | `20261108120000_universal_meal_pricing` | `c855fc562af5a30ce892f734a6686796ce0b57cfb53b7c777e92e8a065711ce7` | same |
| 26 | `20261109120000_modular_pricing_opt_in` | `153c6dfa8c4d57dd43df8d4aff62ef9f20ca85a5fb87e800168079672aadca7d` | same |
| 27 | `20261110120000_modular_pricing_snapshot` | `944a8414906272413824cff3bbf25b44f13f0962acfa9f53743de0e2c0b25fce` | same |
| 28 | `20261111120000_hotel_branding_logo_url` | `7250f642ba0dac807d49cc5e3cdf52044bce711326049b4ecd7369c25585ed91` | same |
| 29 | `20261112120000_custom_rate_rules` | `b3ef5e3143d37024dad9374664537f7ba4189892ae370341eab14e79b175c4aa` | same |
| 30 | `20261113120000_unique_manual_subscription_payment_reference` | `4ce3e0a16a2c9a0da3c227ec141b65cfc6f3b85e977b0d9b45f4e2c050e08460` | same |
| 31 | `20261114120000_repair_pricing_check_constraints` | `45cb6263881b2be2841df81e64735a97642fd9418e2c8296bb93fff472a52c91` | not tracked at HEAD |
| 32 | `20261115120000_append_only_audit_log` | `ab52d7bbf7cad416cd2e9d66406b9a4fe5d431b8c0092b98223e29edab9549f7` | not tracked at HEAD |
| 33 | `20261116120000_payment_reference_reversals` | `52fbef7758bdf7e456b46ba7578bad15e1eb332aa9c8400a4fab25ca7458b527` | not tracked at HEAD |

## Migration-by-migration findings and probe mapping

Each row cites the corresponding `prisma/migrations/<directory>/migration.sql`; line numbers refer to that actual file. The line-numbered source annex below is the exhaustive statement-level evidence for columns/types/enums/values/defaults, keys/FKs/checks, expressions/predicates, DML, functions/triggers, destructive and guarded operations. It also preserves statements that a keyword-based scanner might miss. See the semantic probe rules below for **each** DDL statement; DML/temporary effects require separate evidence, not a catalog claim. This is an evidence index, not a completed independently validated effect-by-effect registry.

| # / directory | Primary finding | Lines | Independent comparison |
|---|---|---|---|
| 1. `20260915161717_init` | **INCOMPLETE** | 1–386 | Eleven enums, 20 tables, per-column defaults/nullability and PKs; six unique indexes and 21 FKs. Matrix is a high-level count, not an effect-to-probe map; full SQL exists in appendix. |
| 2. `20260919202946_add_guest_archive` | **CONFIRMED** | 1–2 | Guest.isArchived BOOLEAN NOT NULL DEFAULT false; current feature is column presence only. |
| 3. `20260920051027_add_inventory_recipes_purchases_wastage` | **INCOMPLETE** | 1–109 | Two enums, InventoryItem decimal type changes and columns, five tables, two unique indexes and nine FKs; matrix omits their individual definitions, which are transcribed in appendix. |
| 4. `20260927141709_add_inventory_item_active` | **CONFIRMED** | 1–2 | InventoryItem.isActive BOOLEAN NOT NULL DEFAULT true; presence probe only. |
| 5. `20260929182000_add_room_is_twin` | **CONFIRMED** | 1–2 | Room.isTwin BOOLEAN NOT NULL DEFAULT false; later dropped by #10. |
| 6. `20261001120000_add_wastage_accountability` | **CONFIRMED** | 4–13 | Two nullable Wastage columns, index and SET NULL/CASCADE user FK; only one column is probed. |
| 7. `20261001140000_normalize_restaurant_menu_categories` | **AMBIGUOUS** | 4–79 | Only INSERT/UPDATE/DELETE, including deletion of merged categories and conflict-ignore seed; schema cannot establish history. |
| 8. `20261001160000_add_dashboard_query_indexes` | **CONFIRMED** | 3–19 | Six indexes; only one name is probed and is not used in a checkpoint. #13 removes five, retaining FolioItem_type_createdAt_idx. |
| 9. `20261001180000_add_room_active_status` | **CONFIRMED** | 3–4 | Room.isActive BOOLEAN NOT NULL DEFAULT true; presence only. |
| 10. `20261002090000_remove_room_is_twin` | **CONFIRMED** | 4 | Drops Room.isTwin, losing any values; absence is observable but earlier #5 history is not recoverable from this column. |
| 11. `20261002090100_add_half_board_meal_plan` | **CONFIRMED** | 4 | Adds HALF_BOARD to MealPlan; existing probe checks only one label, not full ordering. |
| 12. `20261002090200_add_half_board_tariffs` | **AMBIGUOUS** | 7–12 | Only three tariff INSERT values with ON CONFLICT(id) DO NOTHING; #11 and #12 schemas coincide and mutable rows do not prove execution. |
| 13. `20261008123000_multi_tenant_saas_init` | **INCORRECT** | 77–159, 161–178 | Matrix says adds/backfills/enforces hotelId across tenant tables without identifying an exception: AuditLog.hotelId is added/backfilled but is NOT made NOT NULL (97,117,119–136). Notification.message is renamed/backfilled/not-null; AuditLog four old columns are dropped after JSON transformation; duplicate categories are deleted (141–178). Appendix preserves exact SQL. |
| 14. `20261012063000_add_payment_idempotency_key` | **CONFIRMED** | 2–5 | Nullable Payment.idempotencyKey and composite unique index; column-only probe misses index. |
| 15. `20261014020000_add_payment_request_fingerprint` | **CONFIRMED** | 2 | Nullable Payment.requestFingerprint TEXT; presence is not definition proof. |
| 16. `20261019000000_add_saas_subscription` | **INCOMPLETE** | 2–47 | Two enums, Subscription columns/defaults/PK, five indexes, and CASCADE/CASCADE hotel FK; summary does not individually map definitions to probes. |
| 17. `20261027100000_add_membership_department` | **CONFIRMED** | 3–17 | Nullable membership department and conditional single-membership backfill; data is mutable. |
| 18. `20261029120000_add_pos_charge_to_room_idempotency` | **INCOMPLETE** | 18–60 | IF NOT EXISTS columns/index and relation-scoped name-only DO guard for CHECK. Existing wrong same-named objects may survive; CHECK expression, default/types and index semantics need validation. |
| 19. `20261029130000_add_tenant_composite_join_fks` | **INCOMPLETE** | 29–230 | Three data precheck DO blocks; four guarded columns, data updates, NOT NULL, index creation and conditional FK drops/replacements. Critically, comment lines 134–135 says rows never move tenant but WHERE IS DISTINCT FROM at 136–140 updates mismatches; same pattern at 164–168, 187–191, 213–217. Do not treat the comment as proven behavior. |
| 20. `20261031120000_add_pricing_engine` | **INCOMPLETE** | 13–305 | Eight enums and numerous pricing tables, checks, indexes and tenant FKs; matrix lists only four table probes and one column. Full source in appendix, not a complete effect/probe correspondence. |
| 21. `20261031160000_price_version_history` | **INCOMPLETE** | 15–80 | Adds version and nullable links, check, drops two indexes and four FKs IF EXISTS, creates replacement indexes and RESTRICT-delete/CASCADE-update FKs, CREATE OR REPLACE function, DROP IF EXISTS/CREATE UPDATE trigger. Summary does not enumerate all affected objects or guard semantics. |
| 22. `20261101120000_add_reservation_extension_history` | **INCOMPLETE** | 20–79 | ReservationExtension has all columns/PK, four checks, four indexes and three FKs; summary does not enumerate definitions or distinguish RESTRICT delete/CASCADE update. |
| 23. `20261104120000_inventory_request_ledger` | **INCOMPLETE** | 2–17 | InventoryRequest columns/PK/index/FK and stockVersion default; presence/name probes miss definitions. |
| 24. `20261107120000_auth_rate_limit` | **CONFIRMED** | 2–9 | AuthRateLimitBucket key, attempts, expiresAt and PK plus expiry index; no current probe. |
| 25. `20261108120000_universal_meal_pricing` | **INCOMPLETE** | 2–22 | MealPlanCode, RoomType columns and backfill, HotelMealPricing definitions, check, CASCADE/CASCADE FK, unique index. Backfill is not reliably provable from later mutable data; no current probe. |
| 26. `20261109120000_modular_pricing_opt_in` | **CONFIRMED** | 3 | Hotel.useModularPricing BOOLEAN NOT NULL DEFAULT false; no current probe. |
| 27. `20261110120000_modular_pricing_snapshot` | **CONFIRMED** | 2 | PricingModel ADD VALUE MODULAR_PRICING; no current probe. |
| 28. `20261111120000_hotel_branding_logo_url` | **UNVERIFIABLE** | 2–3 | SQL adds nullable logoUrl and conditionally copies non-null logo; SQL alone cannot prove this ran or that data still matches, and no probe exists. |
| 29. `20261112120000_custom_rate_rules` | **INCOMPLETE** | 2–27 | Flag, two tables including DOUBLE PRECISION rates, PKs, FK actions, three checks and four indexes, plus PricingModel enum value; summary omits exact object-level definitions and no probes exist. |
| 30. `20261113120000_unique_manual_subscription_payment_reference` | **CONFIRMED** | 4–8 | AuditLog partial expression unique index on UPPER(BTRIM(metadata referenceCode)), action/entity/non-null predicate; no probe. |
| 31. `20261114120000_repair_pricing_check_constraints` | **AMBIGUOUS** | 6–48 | Locked single DO checks four named definitions/validation/noinherit; missing checks dynamically added, bad definitions rejected. A clean #30 may already satisfy all checks, making #31 a catalog no-op; runtime canonical formatting not verified. |
| 32. `20261115120000_append_only_audit_log` | **INCOMPLETE** | 7–53 | Lock, validate exact prior FK strings, refuse pre-existing function/triggers, dynamically replace both FKs and create function, row UPDATE/DELETE trigger and statement TRUNCATE trigger. No probes; summary omits exact guard and trigger granularity. |
| 33. `20261116120000_payment_reference_reversals` | **INCOMPLETE** | 3–43 | Three nullable columns, selective unique-reference backfill, two unique indexes including one partial, composite FK, normalizer function and BEFORE INSERT OR UPDATE row trigger; summary does not enumerate normalization or legacy-duplicate guard semantics. No probes. |

### Mapping corrections and residual risks

- **#13 nullability:** the high-level phrase “adds/backfills/enforces hotelId across tenant tables” can mislead a registry into incorrectly enforcing NOT NULL on AuditLog. `20261008123000_multi_tenant_saas_init/migration.sql` lines 97, 117, 119–136, 364–365 distinguish nullable AuditLog from required ownership columns. The exact appendix is correct. Correct the summary and create per-table expectations.
- **#19 data correction, not just backfill:** `20261029130000_add_tenant_composite_join_fks/migration.sql` 132–140 and 162–217 replace mismatching non-null hotelIds, not merely fill NULLs. Its source comment that a row can never move to a different tenant is contradicted by its UPDATE predicate. The inventory does not call out that discrepancy. Analyze data integrity and concurrent writers separately; SQL alone does not establish actual row changes.
- **#18 guarded lookalikes:** `20261029120000_add_pos_charge_to_room_idempotency/migration.sql` 18–27, 35–60 skips existing objects by name; it does not validate equivalent definitions. The inventory identifies missing checks, but its short matrix does not explain the guard's consequences. Similar `IF NOT EXISTS` risks exist for #19, lines 132–147, 162–174, 185–196, 211–222.
- **#30/#33 normalize differently:** #30 uses `UPPER(BTRIM(...))` on audit metadata (20261113120000_unique_manual_subscription_payment_reference/migration.sql 4–8); #33 strips six ASCII whitespace characters and translates ASCII lowercase in payments (20261116120000_payment_reference_reversals/migration.sql 7–16, 27–39). Never substitute one expression for the other or assume universal Unicode case/whitespace equivalence.
- **#32 search path and execution environment:** prior FK definitions are compared as exact `pg_get_constraintdef` text, and #31 compares canonical text too (`20261115120000_append_only_audit_log/migration.sql` 14–23; `20261114120000_repair_pricing_check_constraints/migration.sql` 15–40). Search path and PostgreSQL version can affect rendered names/normalization. Compatibility and lock/privilege assumptions require actual supported-version tests; the text comparison itself is source fact, not a demonstrated failure.
- **#22 append-only is not established by its DDL:** `20261101120000_add_reservation_extension_history/migration.sql` 11, 20–79 calls rows append-only in a comment but creates no mutation-blocking trigger. Do not infer behavioral enforcement merely from the comment or unrelated price snapshot trigger in #21. The inventory summary correctly says table/checks/indexes/FKs, but does not flag the comment-versus-DDL distinction.
- Tests named in source or inventory do not establish catalog semantics. The original report's blanket “no feature has a complete, isolated ... test” is an absence-of-evidence assessment, not independently proven by this static migration audit. Earlier local experiment results are not rerun or independently certified here.

## Future probe requirements — correction, not implementation

Apply these rules to **each object and mutation in each numbered source annex**, accounting for expected before/after state and subsequent removal or replacement. A table-only/name-only probe is not enough. SQL may leave schema resolution to search_path: record actual namespace assumptions, not an unsupported assertion that every unqualified CREATE is necessarily public.

1. Relation: namespace, name, relation kind, persistence/partitioning where applicable. Column: table identity, name, type OID/namespace, typmod including decimal precision/scale and timestamp precision, array element, collation, NOT NULL, normalized default, generated/identity flags. Check both expected removals and renamed columns. A catalog cannot prove historical backfills or discarded data.
2. Enum: schema, name and exact ordered labels; distinguish additions at #11/#27/#29 and any uncommitted visibility assumptions. Do not infer prior history from only final enum membership.
3. PK/unique/check/FK: owning and referenced namespaces/relations, ordered columns, check expression, validation, enforcement where supported, inheritance, deferrability and initial mode; FK match type and both UPDATE/DELETE actions. Preserve CASCADE versus RESTRICT as written, rather than forcing one policy. Constraint-backed indexes must be associated with their constraints.
4. Index: schema, owning relation, access method, unique and null semantics, key and INCLUDE columns/order, expressions, predicate, collations/opclasses and sort/null options, validity, readiness and relevant live state. Probe #30 and #33 predicates and expressions individually. `pg_indexes` name alone is inadequate.
5. Function: namespace, name, argument and return types, language, normalized body, volatility, strictness, security-definer/invoker, configuration/search_path and ownership/privilege assumptions. Trigger: table/schema, name, enabled mode including replica behavior, timing, events, row/statement granularity, WHEN/arguments and exact function identity. Definitions alone do not prove privilege or operational protection.
6. Data updates/deletions, guarded branches and transient drops: specify provenance and outcome as a separate untrusted history/data concern, with explicit human evidence and ambiguity. Default expressions alone do not demonstrate whether historical rows were rewritten. Guarded execution or preflight success cannot be inferred from object names.

These are semantic requirements, not executable probes. The source annex supplies exact expected values; an independently reviewed object-by-object registry and catalog comparison are still required. Do not accept a partial parser as a completeness oracle for DO/EXECUTE.

## History ambiguity and ledger

- #7 (`20261001140000_normalize_restaurant_menu_categories`, 4–79) and #12 (`20261002090200_add_half_board_tariffs`, 7–12) change only data, so their schema immediately before and after is identical. Rows are mutable and conflict-ignore permits pre-existing IDs: current contents cannot prove the statements ran.
- #31 (`20261114120000_repair_pricing_check_constraints`, 13–45) is a no-op on a schema with the four expected validated checks, which are originally declared in #25 lines 18–20 and #29 lines 8–10, 18–21. Assuming PostgreSQL renders the expected canonical strings, successful #30 and #31 may have identical catalog definitions; verify that rendering in the supported engine. If checks were missing, #31 adds them, so not all pre/post schemas are identical.
- #5 then #10 (`20260929182000_add_room_is_twin` line 2; `20261002090000_remove_room_is_twin` line 4): this transient column leaves no evidence of its former existence once removed. This does **not** by itself imply complete adjacent prefix #4 and #10 are identical: #6–#9 introduce other effects. #13 removes five of #8's indexes (`20261001160000_add_dashboard_query_indexes` 3–19; `20261008123000_multi_tenant_saas_init` 182–190), erasing those individual historical markers, although other effects remain. No exhaustive proof of all prefix equivalence classes is possible from this limited static review.
- To disambiguate history, require authenticated, trustworthy ledger provenance, exact names/order and SQL checksums, contiguous successful migrations, correct applied/finished state, and no unresolved failed/rolled-back, duplicate or contradictory records. Even that evidence needs trust in the process that created it: manually inserted, forged or historically baselined rows are not inherently proof that DML ran. Resolve uncertainty with audited evidence and explicit refusal; do not manufacture ledger entries or infer history from mutable rows.

## Architecture reassessment

A cumulative effect registry is a promising direction, but **not yet a safe specification**. It needs a formally reviewed object-level ledger covering destructive/conditional/dynamic operations, catalog semantics and allowed version differences; a complete namespace/object universe for empty detection; explicit equivalence classes and data/history uncertainty; and defined handling of unexpected objects, mixed states, broken prerequisites and later objects appearing early. Use sets of compatible prefixes, not first/latest match. Reject contradictory, incomplete or untrustworthy ledger evidence rather than letting it override a damaged schema. Schema classification alone cannot establish execution history, writer quiescence or prevent DDL races. The registry's proposed DDL-control/maintenance design has not been demonstrated against privileged/non-cooperating sessions. Supported PostgreSQL/Prisma versions, statement/transaction boundaries, lock coverage, crash recovery and permissions need independent review and tests. Stage 2 implementation is **not safe to begin as an approved repair** until these specification and evidence gaps are resolved; a separately authorized design/testing effort is a different decision.

## Prioritized corrections before implementation

1. Correct #13 nullable AuditLog distinction and document #19's mismatch-updating SQL; explicitly flag #22's unenforced append-only comment and #30/#33 differing normalization.
2. Independently build and cross-review a complete statement/effect-to-probe/test registry, including every object in the source annex, guards, dynamic SQL, data-only effects and lifecycle removals. Do not treat the source appendix itself as a mapped registry.
3. Specify explicit ambiguity/provenance handling for #7, #12, #31 and transient effects; define auditable refusal/decision flow without falsifying history.
4. Define and validate full catalog semantics, empty schema boundary, unexpected objects and schema resolution on supported PostgreSQL versions.
5. Design independently verifiable no-DDL and privilege controls and recovery behavior across every adoption path; then test healthy prefixes, damaged/partial/mixed states, ledger contradictions and two-session races on disposable PostgreSQL with pinned Prisma. None were run in this audit.

## Source evidence annex: exact SQL, independently read

Each code block is the actual current migration source, with one-based SQL file line numbers added for citation. These are evidence, not executed code. Full original SQL and hashes remain unchanged in the original inventory. All statements are retained, including `DO`, dynamic `EXECUTE`, DML and comments; comments are not evidence that the described behavior occurred. For object-specific future probes apply the semantic rules above to the exact statement and its lifecycle, and manually expand dynamic statements. No claim of runtime behavior or per-effect catalog test is implied.

### 1. `prisma/migrations/20260915161717_init/migration.sql`

```text
0001 -- CreateEnum
0002 CREATE TYPE "RoleName" AS ENUM ('ADMIN', 'MANAGER', 'RECEPTIONIST', 'HOUSEKEEPER', 'WAITER', 'CASHIER', 'ACCOUNTANT', 'TECHNICIAN');
0003 
0004 -- CreateEnum
0005 CREATE TYPE "RoomStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'OCCUPIED', 'DIRTY', 'CLEANING', 'READY', 'MAINTENANCE', 'OUT_OF_ORDER');
0006 
0007 -- CreateEnum
0008 CREATE TYPE "MealPlan" AS ENUM ('BED_ONLY', 'BED_AND_BREAKFAST');
0009 
0010 -- CreateEnum
0011 CREATE TYPE "ReservationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW');
0012 
0013 -- CreateEnum
0014 CREATE TYPE "BookingSource" AS ENUM ('WALK_IN', 'PHONE', 'WEBSITE', 'OTA', 'CORPORATE', 'OTHER');
0015 
0016 -- CreateEnum
0017 CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE', 'RESTAURANT', 'LAUNDRY', 'OTHER_SERVICE', 'DISCOUNT', 'TAX');
0018 
0019 -- CreateEnum
0020 CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED');
0021 
0022 -- CreateEnum
0023 CREATE TYPE "HousekeepingStatus" AS ENUM ('NEEDS_CLEANING', 'IN_PROGRESS', 'READY_FOR_INSPECTION', 'READY');
0024 
0025 -- CreateEnum
0026 CREATE TYPE "MaintenanceStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_PARTS', 'COMPLETED');
0027 
0028 -- CreateEnum
0029 CREATE TYPE "OrderStatus" AS ENUM ('OPEN', 'PAID', 'CANCELLED');
0030 
0031 -- CreateEnum
0032 CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED');
0033 
0034 -- CreateTable
0035 CREATE TABLE "User" (
0036     "id" TEXT NOT NULL,
0037     "name" TEXT NOT NULL,
0038     "email" TEXT NOT NULL,
0039     "phone" TEXT,
0040     "passwordHash" TEXT NOT NULL,
0041     "role" "RoleName" NOT NULL,
0042     "department" TEXT,
0043     "isActive" BOOLEAN NOT NULL DEFAULT true,
0044     "lastLoginAt" TIMESTAMP(3),
0045     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0046     "updatedAt" TIMESTAMP(3) NOT NULL,
0047 
0048     CONSTRAINT "User_pkey" PRIMARY KEY ("id")
0049 );
0050 
0051 -- CreateTable
0052 CREATE TABLE "RoomType" (
0053     "id" TEXT NOT NULL,
0054     "name" TEXT NOT NULL,
0055     "description" TEXT,
0056     "baseRate" DECIMAL(10,2) NOT NULL,
0057     "capacity" INTEGER NOT NULL DEFAULT 2,
0058     "mealPlan" "MealPlan",
0059     "amenities" TEXT[] DEFAULT ARRAY[]::TEXT[],
0060     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0061     "updatedAt" TIMESTAMP(3) NOT NULL,
0062 
0063     CONSTRAINT "RoomType_pkey" PRIMARY KEY ("id")
0064 );
0065 
0066 -- CreateTable
0067 CREATE TABLE "Room" (
0068     "id" TEXT NOT NULL,
0069     "number" TEXT NOT NULL,
0070     "floor" TEXT,
0071     "roomTypeId" TEXT NOT NULL,
0072     "status" "RoomStatus" NOT NULL DEFAULT 'AVAILABLE',
0073     "notes" TEXT,
0074     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0075     "updatedAt" TIMESTAMP(3) NOT NULL,
0076 
0077     CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
0078 );
0079 
0080 -- CreateTable
0081 CREATE TABLE "Guest" (
0082     "id" TEXT NOT NULL,
0083     "fullName" TEXT NOT NULL,
0084     "phone" TEXT,
0085     "email" TEXT,
0086     "idNumber" TEXT,
0087     "nationality" TEXT,
0088     "vehicleRegistration" TEXT,
0089     "notes" TEXT,
0090     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0091     "updatedAt" TIMESTAMP(3) NOT NULL,
0092 
0093     CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
0094 );
0095 
0096 -- CreateTable
0097 CREATE TABLE "Reservation" (
0098     "id" TEXT NOT NULL,
0099     "code" TEXT NOT NULL,
0100     "guestId" TEXT NOT NULL,
0101     "checkInDate" TIMESTAMP(3) NOT NULL,
0102     "checkOutDate" TIMESTAMP(3) NOT NULL,
0103     "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
0104     "source" "BookingSource" NOT NULL DEFAULT 'WALK_IN',
0105     "adults" INTEGER NOT NULL DEFAULT 1,
0106     "children" INTEGER NOT NULL DEFAULT 0,
0107     "paymentMode" TEXT,
0108     "discount" DECIMAL(10,2),
0109     "notes" TEXT,
0110     "createdById" TEXT NOT NULL,
0111     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0112     "updatedAt" TIMESTAMP(3) NOT NULL,
0113 
0114     CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
0115 );
0116 
0117 -- CreateTable
0118 CREATE TABLE "ReservationRoom" (
0119     "id" TEXT NOT NULL,
0120     "reservationId" TEXT NOT NULL,
0121     "roomId" TEXT NOT NULL,
0122     "rate" DECIMAL(10,2) NOT NULL,
0123 
0124     CONSTRAINT "ReservationRoom_pkey" PRIMARY KEY ("id")
0125 );
0126 
0127 -- CreateTable
0128 CREATE TABLE "Folio" (
0129     "id" TEXT NOT NULL,
0130     "guestId" TEXT NOT NULL,
0131     "reservationId" TEXT,
0132     "isClosed" BOOLEAN NOT NULL DEFAULT false,
0133     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0134     "updatedAt" TIMESTAMP(3) NOT NULL,
0135 
0136     CONSTRAINT "Folio_pkey" PRIMARY KEY ("id")
0137 );
0138 
0139 -- CreateTable
0140 CREATE TABLE "FolioItem" (
0141     "id" TEXT NOT NULL,
0142     "folioId" TEXT NOT NULL,
0143     "type" "FolioItemType" NOT NULL,
0144     "description" TEXT NOT NULL,
0145     "quantity" INTEGER NOT NULL DEFAULT 1,
0146     "unitPrice" DECIMAL(10,2) NOT NULL,
0147     "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
0148     "total" DECIMAL(10,2) NOT NULL,
0149     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0150 
0151     CONSTRAINT "FolioItem_pkey" PRIMARY KEY ("id")
0152 );
0153 
0154 -- CreateTable
0155 CREATE TABLE "PaymentMethod" (
0156     "id" TEXT NOT NULL,
0157     "name" TEXT NOT NULL,
0158     "isActive" BOOLEAN NOT NULL DEFAULT true,
0159 
0160     CONSTRAINT "PaymentMethod_pkey" PRIMARY KEY ("id")
0161 );
0162 
0163 -- CreateTable
0164 CREATE TABLE "Payment" (
0165     "id" TEXT NOT NULL,
0166     "folioId" TEXT NOT NULL,
0167     "paymentMethodId" TEXT NOT NULL,
0168     "amount" DECIMAL(10,2) NOT NULL,
0169     "reference" TEXT,
0170     "status" "PaymentStatus" NOT NULL DEFAULT 'COMPLETED',
0171     "cashierId" TEXT NOT NULL,
0172     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0173 
0174     CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
0175 );
0176 
0177 -- CreateTable
0178 CREATE TABLE "HousekeepingTask" (
0179     "id" TEXT NOT NULL,
0180     "roomId" TEXT NOT NULL,
0181     "status" "HousekeepingStatus" NOT NULL DEFAULT 'NEEDS_CLEANING',
0182     "assigneeId" TEXT,
0183     "priority" TEXT NOT NULL DEFAULT 'normal',
0184     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0185     "updatedAt" TIMESTAMP(3) NOT NULL,
0186 
0187     CONSTRAINT "HousekeepingTask_pkey" PRIMARY KEY ("id")
0188 );
0189 
0190 -- CreateTable
0191 CREATE TABLE "MaintenanceTicket" (
0192     "id" TEXT NOT NULL,
0193     "roomId" TEXT,
0194     "title" TEXT NOT NULL,
0195     "description" TEXT,
0196     "priority" TEXT NOT NULL DEFAULT 'normal',
0197     "status" "MaintenanceStatus" NOT NULL DEFAULT 'OPEN',
0198     "assigneeId" TEXT,
0199     "cost" DECIMAL(10,2),
0200     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0201     "updatedAt" TIMESTAMP(3) NOT NULL,
0202 
0203     CONSTRAINT "MaintenanceTicket_pkey" PRIMARY KEY ("id")
0204 );
0205 
0206 -- CreateTable
0207 CREATE TABLE "MenuCategory" (
0208     "id" TEXT NOT NULL,
0209     "name" TEXT NOT NULL,
0210 
0211     CONSTRAINT "MenuCategory_pkey" PRIMARY KEY ("id")
0212 );
0213 
0214 -- CreateTable
0215 CREATE TABLE "MenuItem" (
0216     "id" TEXT NOT NULL,
0217     "categoryId" TEXT NOT NULL,
0218     "name" TEXT NOT NULL,
0219     "price" DECIMAL(10,2) NOT NULL,
0220     "isActive" BOOLEAN NOT NULL DEFAULT true,
0221 
0222     CONSTRAINT "MenuItem_pkey" PRIMARY KEY ("id")
0223 );
0224 
0225 -- CreateTable
0226 CREATE TABLE "Order" (
0227     "id" TEXT NOT NULL,
0228     "status" "OrderStatus" NOT NULL DEFAULT 'PAID',
0229     "paymentMethodId" TEXT,
0230     "folioId" TEXT,
0231     "total" DECIMAL(10,2) NOT NULL,
0232     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0233 
0234     CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
0235 );
0236 
0237 -- CreateTable
0238 CREATE TABLE "OrderItem" (
0239     "id" TEXT NOT NULL,
0240     "orderId" TEXT NOT NULL,
0241     "menuItemId" TEXT,
0242     "name" TEXT NOT NULL,
0243     "unitPrice" DECIMAL(10,2) NOT NULL,
0244     "quantity" INTEGER NOT NULL,
0245     "total" DECIMAL(10,2) NOT NULL,
0246 
0247     CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
0248 );
0249 
0250 -- CreateTable
0251 CREATE TABLE "InventoryItem" (
0252     "id" TEXT NOT NULL,
0253     "sku" TEXT NOT NULL,
0254     "name" TEXT NOT NULL,
0255     "category" TEXT NOT NULL,
0256     "unit" TEXT NOT NULL,
0257     "currentStock" DECIMAL(10,2) NOT NULL DEFAULT 0,
0258     "reorderLevel" DECIMAL(10,2) NOT NULL DEFAULT 0,
0259     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0260     "updatedAt" TIMESTAMP(3) NOT NULL,
0261 
0262     CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
0263 );
0264 
0265 -- CreateTable
0266 CREATE TABLE "Expense" (
0267     "id" TEXT NOT NULL,
0268     "category" TEXT NOT NULL,
0269     "description" TEXT NOT NULL,
0270     "amount" DECIMAL(10,2) NOT NULL,
0271     "paymentMethod" TEXT NOT NULL,
0272     "supplier" TEXT,
0273     "reference" TEXT,
0274     "status" "ExpenseStatus" NOT NULL DEFAULT 'APPROVED',
0275     "requestedById" TEXT NOT NULL,
0276     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0277 
0278     CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
0279 );
0280 
0281 -- CreateTable
0282 CREATE TABLE "Notification" (
0283     "id" TEXT NOT NULL,
0284     "title" TEXT NOT NULL,
0285     "body" TEXT,
0286     "isRead" BOOLEAN NOT NULL DEFAULT false,
0287     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0288 
0289     CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
0290 );
0291 
0292 -- CreateTable
0293 CREATE TABLE "AuditLog" (
0294     "id" TEXT NOT NULL,
0295     "userId" TEXT NOT NULL,
0296     "action" TEXT NOT NULL,
0297     "entityType" TEXT,
0298     "entityId" TEXT,
0299     "before" JSONB,
0300     "after" JSONB,
0301     "reason" TEXT,
0302     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0303 
0304     CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
0305 );
0306 
0307 -- CreateIndex
0308 CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
0309 
0310 -- CreateIndex
0311 CREATE UNIQUE INDEX "Room_number_key" ON "Room"("number");
0312 
0313 -- CreateIndex
0314 CREATE UNIQUE INDEX "Reservation_code_key" ON "Reservation"("code");
0315 
0316 -- CreateIndex
0317 CREATE UNIQUE INDEX "ReservationRoom_reservationId_roomId_key" ON "ReservationRoom"("reservationId", "roomId");
0318 
0319 -- CreateIndex
0320 CREATE UNIQUE INDEX "PaymentMethod_name_key" ON "PaymentMethod"("name");
0321 
0322 -- CreateIndex
0323 CREATE UNIQUE INDEX "InventoryItem_sku_key" ON "InventoryItem"("sku");
0324 
0325 -- AddForeignKey
0326 ALTER TABLE "Room" ADD CONSTRAINT "Room_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "RoomType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0327 
0328 -- AddForeignKey
0329 ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0330 
0331 -- AddForeignKey
0332 ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0333 
0334 -- AddForeignKey
0335 ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0336 
0337 -- AddForeignKey
0338 ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0339 
0340 -- AddForeignKey
0341 ALTER TABLE "Folio" ADD CONSTRAINT "Folio_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0342 
0343 -- AddForeignKey
0344 ALTER TABLE "Folio" ADD CONSTRAINT "Folio_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0345 
0346 -- AddForeignKey
0347 ALTER TABLE "FolioItem" ADD CONSTRAINT "FolioItem_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0348 
0349 -- AddForeignKey
0350 ALTER TABLE "Payment" ADD CONSTRAINT "Payment_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0351 
0352 -- AddForeignKey
0353 ALTER TABLE "Payment" ADD CONSTRAINT "Payment_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0354 
0355 -- AddForeignKey
0356 ALTER TABLE "Payment" ADD CONSTRAINT "Payment_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0357 
0358 -- AddForeignKey
0359 ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0360 
0361 -- AddForeignKey
0362 ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0363 
0364 -- AddForeignKey
0365 ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0366 
0367 -- AddForeignKey
0368 ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0369 
0370 -- AddForeignKey
0371 ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "MenuCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0372 
0373 -- AddForeignKey
0374 ALTER TABLE "Order" ADD CONSTRAINT "Order_paymentMethodId_fkey" FOREIGN KEY ("paymentMethodId") REFERENCES "PaymentMethod"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0375 
0376 -- AddForeignKey
0377 ALTER TABLE "Order" ADD CONSTRAINT "Order_folioId_fkey" FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0378 
0379 -- AddForeignKey
0380 ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0381 
0382 -- AddForeignKey
0383 ALTER TABLE "Expense" ADD CONSTRAINT "Expense_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0384 
0385 -- AddForeignKey
0386 ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

### 2. `prisma/migrations/20260919202946_add_guest_archive/migration.sql`

```text
0001 -- AlterTable
0002 ALTER TABLE "Guest" ADD COLUMN     "isArchived" BOOLEAN NOT NULL DEFAULT false;
```

### 3. `prisma/migrations/20260920051027_add_inventory_recipes_purchases_wastage/migration.sql`

```text
0001 -- CreateEnum
0002 CREATE TYPE "StockMovementType" AS ENUM ('PURCHASE', 'MEAL_SALE', 'WASTAGE', 'ADJUSTMENT', 'OPENING_BALANCE');
0003 
0004 -- CreateEnum
0005 CREATE TYPE "WastageReason" AS ENUM ('SPOILAGE', 'EXPIRED', 'BURNT', 'DAMAGED', 'PREP_WASTE', 'OTHER');
0006 
0007 -- AlterTable
0008 ALTER TABLE "InventoryItem" ADD COLUMN     "costPerUnit" DECIMAL(10,4) NOT NULL DEFAULT 0,
0009 ADD COLUMN     "supplier" TEXT,
0010 ALTER COLUMN "currentStock" SET DATA TYPE DECIMAL(12,2),
0011 ALTER COLUMN "reorderLevel" SET DATA TYPE DECIMAL(12,2);
0012 
0013 -- CreateTable
0014 CREATE TABLE "Recipe" (
0015     "id" TEXT NOT NULL,
0016     "menuItemId" TEXT NOT NULL,
0017     "portions" INTEGER NOT NULL DEFAULT 1,
0018     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0019     "updatedAt" TIMESTAMP(3) NOT NULL,
0020 
0021     CONSTRAINT "Recipe_pkey" PRIMARY KEY ("id")
0022 );
0023 
0024 -- CreateTable
0025 CREATE TABLE "RecipeIngredient" (
0026     "id" TEXT NOT NULL,
0027     "recipeId" TEXT NOT NULL,
0028     "inventoryItemId" TEXT NOT NULL,
0029     "quantity" DECIMAL(10,2) NOT NULL,
0030 
0031     CONSTRAINT "RecipeIngredient_pkey" PRIMARY KEY ("id")
0032 );
0033 
0034 -- CreateTable
0035 CREATE TABLE "StockMovement" (
0036     "id" TEXT NOT NULL,
0037     "inventoryItemId" TEXT NOT NULL,
0038     "type" "StockMovementType" NOT NULL,
0039     "quantity" DECIMAL(12,2) NOT NULL,
0040     "beforeQty" DECIMAL(12,2) NOT NULL,
0041     "afterQty" DECIMAL(12,2) NOT NULL,
0042     "reference" TEXT,
0043     "userId" TEXT,
0044     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0045 
0046     CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
0047 );
0048 
0049 -- CreateTable
0050 CREATE TABLE "Purchase" (
0051     "id" TEXT NOT NULL,
0052     "inventoryItemId" TEXT NOT NULL,
0053     "supplier" TEXT NOT NULL,
0054     "invoiceNumber" TEXT,
0055     "quantity" DECIMAL(12,2) NOT NULL,
0056     "unitCost" DECIMAL(10,4) NOT NULL,
0057     "totalCost" DECIMAL(10,2) NOT NULL,
0058     "purchaseDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0059     "createdById" TEXT NOT NULL,
0060     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0061 
0062     CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
0063 );
0064 
0065 -- CreateTable
0066 CREATE TABLE "Wastage" (
0067     "id" TEXT NOT NULL,
0068     "inventoryItemId" TEXT NOT NULL,
0069     "quantity" DECIMAL(12,2) NOT NULL,
0070     "reason" "WastageReason" NOT NULL,
0071     "department" TEXT,
0072     "recordedById" TEXT NOT NULL,
0073     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0074 
0075     CONSTRAINT "Wastage_pkey" PRIMARY KEY ("id")
0076 );
0077 
0078 -- CreateIndex
0079 CREATE UNIQUE INDEX "Recipe_menuItemId_key" ON "Recipe"("menuItemId");
0080 
0081 -- CreateIndex
0082 CREATE UNIQUE INDEX "RecipeIngredient_recipeId_inventoryItemId_key" ON "RecipeIngredient"("recipeId", "inventoryItemId");
0083 
0084 -- AddForeignKey
0085 ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0086 
0087 -- AddForeignKey
0088 ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0089 
0090 -- AddForeignKey
0091 ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0092 
0093 -- AddForeignKey
0094 ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0095 
0096 -- AddForeignKey
0097 ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0098 
0099 -- AddForeignKey
0100 ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0101 
0102 -- AddForeignKey
0103 ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0104 
0105 -- AddForeignKey
0106 ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0107 
0108 -- AddForeignKey
0109 ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
```

### 4. `prisma/migrations/20260927141709_add_inventory_item_active/migration.sql`

```text
0001 -- AlterTable
0002 ALTER TABLE "InventoryItem" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true;
```

### 5. `prisma/migrations/20260929182000_add_room_is_twin/migration.sql`

```text
0001 -- AlterTable
0002 ALTER TABLE "Room" ADD COLUMN     "isTwin" BOOLEAN NOT NULL DEFAULT false;
```

### 6. `prisma/migrations/20261001120000_add_wastage_accountability/migration.sql`

```text
0001 -- Preserve who was accountable for each wastage event separately from the
0002 -- manager who recorded it. Both fields are nullable so existing history
0003 -- remains valid; the API requires accountability for every new record.
0004 ALTER TABLE "Wastage"
0005 ADD COLUMN "accountableUserId" TEXT,
0006 ADD COLUMN "accountableName" TEXT;
0007 
0008 CREATE INDEX "Wastage_accountableUserId_idx" ON "Wastage"("accountableUserId");
0009 
0010 ALTER TABLE "Wastage"
0011 ADD CONSTRAINT "Wastage_accountableUserId_fkey"
0012 FOREIGN KEY ("accountableUserId") REFERENCES "User"("id")
0013 ON DELETE SET NULL ON UPDATE CASCADE;
```

### 7. `prisma/migrations/20261001140000_normalize_restaurant_menu_categories/migration.sql`

```text
0001 -- Establish the four required Restaurant POS categories with stable IDs.
0002 -- Existing items are preserved: duplicate meal-period categories are merged,
0003 -- and Brunch items are moved into Breakfast before Brunch is removed.
0004 INSERT INTO "MenuCategory" ("id", "name")
0005 VALUES
0006   ('seed-cat-breakfast', 'Breakfast'),
0007   ('seed-cat-lunch', 'Lunch'),
0008   ('seed-cat-dinner', 'Dinner'),
0009   ('seed-cat-ala-carte', 'Ala carte')
0010 ON CONFLICT ("id") DO NOTHING;
0011 
0012 -- Breakfast absorbs duplicate Breakfast categories and all Brunch items.
0013 UPDATE "MenuItem"
0014 SET "categoryId" = 'seed-cat-breakfast'
0015 WHERE "categoryId" IN (
0016   SELECT "id"
0017   FROM "MenuCategory"
0018   WHERE "id" <> 'seed-cat-breakfast'
0019     AND LOWER(BTRIM("name")) IN ('breakfast', 'brunch')
0020 );
0021 DELETE FROM "MenuCategory"
0022 WHERE "id" <> 'seed-cat-breakfast'
0023   AND LOWER(BTRIM("name")) IN ('breakfast', 'brunch');
0024 UPDATE "MenuCategory" SET "name" = 'Breakfast' WHERE "id" = 'seed-cat-breakfast';
0025 
0026 -- Merge every case/spacing variation of Lunch into one category.
0027 UPDATE "MenuItem"
0028 SET "categoryId" = 'seed-cat-lunch'
0029 WHERE "categoryId" IN (
0030   SELECT "id"
0031   FROM "MenuCategory"
0032   WHERE "id" <> 'seed-cat-lunch'
0033     AND LOWER(BTRIM("name")) = 'lunch'
0034 );
0035 DELETE FROM "MenuCategory"
0036 WHERE "id" <> 'seed-cat-lunch'
0037   AND LOWER(BTRIM("name")) = 'lunch';
0038 UPDATE "MenuCategory" SET "name" = 'Lunch' WHERE "id" = 'seed-cat-lunch';
0039 
0040 -- Merge duplicate Dinner categories.
0041 UPDATE "MenuItem"
0042 SET "categoryId" = 'seed-cat-dinner'
0043 WHERE "categoryId" IN (
0044   SELECT "id"
0045   FROM "MenuCategory"
0046   WHERE "id" <> 'seed-cat-dinner'
0047     AND LOWER(BTRIM("name")) = 'dinner'
0048 );
0049 DELETE FROM "MenuCategory"
0050 WHERE "id" <> 'seed-cat-dinner'
0051   AND LOWER(BTRIM("name")) = 'dinner';
0052 UPDATE "MenuCategory" SET "name" = 'Dinner' WHERE "id" = 'seed-cat-dinner';
0053 
0054 -- Normalize common spellings of Ala carte without touching unrelated
0055 -- categories such as Drinks or Desserts.
0056 UPDATE "MenuItem"
0057 SET "categoryId" = 'seed-cat-ala-carte'
0058 WHERE "categoryId" IN (
0059   SELECT "id"
0060   FROM "MenuCategory"
0061   WHERE "id" <> 'seed-cat-ala-carte'
0062     AND LOWER(BTRIM("name")) IN (
0063       'ala carte',
0064       'a la carte',
0065       'à la carte',
0066       'ala-carte',
0067       'a-la-carte'
0068     )
0069 );
0070 DELETE FROM "MenuCategory"
0071 WHERE "id" <> 'seed-cat-ala-carte'
0072   AND LOWER(BTRIM("name")) IN (
0073     'ala carte',
0074     'a la carte',
0075     'à la carte',
0076     'ala-carte',
0077     'a-la-carte'
0078   );
0079 UPDATE "MenuCategory" SET "name" = 'Ala carte' WHERE "id" = 'seed-cat-ala-carte';
```

### 8. `prisma/migrations/20261001160000_add_dashboard_query_indexes/migration.sql`

```text
0001 -- Index the filters and joins used on every Restaurant POS and Front Desk
0002 -- dashboard load. These are additive indexes and do not alter business data.
0003 CREATE INDEX "Reservation_status_checkInDate_idx"
0004 ON "Reservation"("status", "checkInDate");
0005 
0006 CREATE INDEX "Reservation_status_checkOutDate_idx"
0007 ON "Reservation"("status", "checkOutDate");
0008 
0009 CREATE INDEX "Folio_isClosed_idx"
0010 ON "Folio"("isClosed");
0011 
0012 CREATE INDEX "Folio_reservationId_idx"
0013 ON "Folio"("reservationId");
0014 
0015 CREATE INDEX "FolioItem_type_createdAt_idx"
0016 ON "FolioItem"("type", "createdAt");
0017 
0018 CREATE INDEX "MenuItem_categoryId_isActive_idx"
0019 ON "MenuItem"("categoryId", "isActive");
```

### 9. `prisma/migrations/20261001180000_add_room_active_status/migration.sql`

```text
0001 -- Preserve reservation, folio, housekeeping, and maintenance history when a
0002 -- room is removed from the hotel's active inventory.
0003 ALTER TABLE "Room"
0004 ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
```

### 10. `prisma/migrations/20261002090000_remove_room_is_twin/migration.sql`

```text
0001 -- Rooms 27 and 28 were flagged as fixed twin-bed rooms, which locked them to a
0002 -- Twin tariff and blocked every other occupancy. Occupancy is now chosen per
0003 -- booking for every room, so the flag goes away and all rooms behave alike.
0004 ALTER TABLE "Room" DROP COLUMN "isTwin";
```

### 11. `prisma/migrations/20261002090100_add_half_board_meal_plan/migration.sql`

```text
0001 -- Adds Half Board to the meal plans the hotel can sell.
0002 -- Safe to run on a live database: it only widens the allowed values. The
0003 -- existing rows and tariffs are untouched.
0004 ALTER TYPE "MealPlan" ADD VALUE 'HALF_BOARD';
```

### 12. `prisma/migrations/20261002090200_add_half_board_tariffs/migration.sql`

```text
0001 -- Half Board nightly rates for Axis Hotel Nakuru.
0002 -- Separate migration from the enum change above on purpose: PostgreSQL cannot
0003 -- use a new enum value in the same transaction that created it.
0004 --
0005 -- ON CONFLICT DO NOTHING means a price edited in the Rooms screen is never
0006 -- overwritten by a later deploy.
0007 INSERT INTO "RoomType" ("id", "name", "baseRate", "capacity", "mealPlan", "amenities", "createdAt", "updatedAt")
0008 VALUES
0009   ('tariff-single-hb', 'Single — Half Board', 3400, 1, 'HALF_BOARD', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
0010   ('tariff-double-hb', 'Double — Half Board', 5300, 2, 'HALF_BOARD', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
0011   ('tariff-triple-hb', 'Twin — Half Board',   5800, 2, 'HALF_BOARD', ARRAY[]::TEXT[], CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
0012 ON CONFLICT ("id") DO NOTHING;
```

### 13. `prisma/migrations/20261008123000_multi_tenant_saas_init/migration.sql`

```text
0001 -- Convert the existing single-hotel schema into a tenant-scoped schema.
0002 -- This migration intentionally alters and backfills the tables established by
0003 -- the preceding migrations; it is not a second initial-schema snapshot.
0004 
0005 -- New tenancy-specific enums. Application enums already created by the
0006 -- single-hotel migrations (RoomStatus, MealPlan, etc.) are reused below.
0007 CREATE TYPE "PlatformRole" AS ENUM ('PLATFORM_SUPER_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_BILLING');
0008 CREATE TYPE "HotelRole" AS ENUM ('HOTEL_OWNER', 'HOTEL_ADMIN', 'MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPER', 'WAITER', 'CASHIER', 'TECHNICIAN');
0009 CREATE TYPE "HotelStatus" AS ENUM ('ACTIVE', 'TRIALING', 'SUSPENDED', 'CANCELLED');
0010 CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'INVITED');
0011 CREATE TYPE "NotificationType" AS ENUM ('SYSTEM', 'RESERVATION', 'HOUSEKEEPING', 'MAINTENANCE', 'STOCK_ALERT', 'BILLING');
0012 
0013 CREATE TABLE "Hotel" (
0014     "id" TEXT NOT NULL,
0015     "name" TEXT NOT NULL,
0016     "slug" TEXT NOT NULL,
0017     "logo" TEXT,
0018     "email" TEXT,
0019     "phone" TEXT,
0020     "address" TEXT,
0021     "currency" TEXT NOT NULL DEFAULT 'KES',
0022     "timezone" TEXT NOT NULL DEFAULT 'Africa/Nairobi',
0023     "settings" JSONB,
0024     "status" "HotelStatus" NOT NULL DEFAULT 'ACTIVE',
0025     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0026     "updatedAt" TIMESTAMP(3) NOT NULL,
0027     CONSTRAINT "Hotel_pkey" PRIMARY KEY ("id")
0028 );
0029 
0030 CREATE TABLE "HotelMembership" (
0031     "id" TEXT NOT NULL,
0032     "userId" TEXT NOT NULL,
0033     "hotelId" TEXT NOT NULL,
0034     "role" "HotelRole" NOT NULL,
0035     "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
0036     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0037     "updatedAt" TIMESTAMP(3) NOT NULL,
0038     CONSTRAINT "HotelMembership_pkey" PRIMARY KEY ("id")
0039 );
0040 
0041 CREATE UNIQUE INDEX "Hotel_slug_key" ON "Hotel"("slug");
0042 CREATE INDEX "Hotel_status_idx" ON "Hotel"("status");
0043 CREATE UNIQUE INDEX "HotelMembership_userId_hotelId_key" ON "HotelMembership"("userId", "hotelId");
0044 CREATE INDEX "HotelMembership_hotelId_role_idx" ON "HotelMembership"("hotelId", "role");
0045 CREATE INDEX "HotelMembership_userId_status_idx" ON "HotelMembership"("userId", "status");
0046 
0047 -- The old application had one property and stored property-wide rows without
0048 -- tenant IDs. Keep that data together under a deterministic, clearly named
0049 -- legacy tenant so every existing row receives an explicit owner.
0050 INSERT INTO "Hotel" ("id", "name", "slug", "currency", "timezone", "status", "createdAt", "updatedAt")
0051 VALUES ('legacy-hotel', 'Legacy Hotel', 'legacy-hotel', 'KES', 'Africa/Nairobi', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
0052 
0053 -- Move the old per-user role into the new tenant membership relation. Legacy
0054 -- ADMIN users had the broadest property privileges and become hotel owners;
0055 -- all other role labels map one-to-one to their tenant-scoped equivalents.
0056 ALTER TABLE "User" ADD COLUMN "platformRole" "PlatformRole";
0057 INSERT INTO "HotelMembership" ("id", "userId", "hotelId", "role", "status", "createdAt", "updatedAt")
0058 SELECT
0059     'legacy-membership:' || "id",
0060     "id",
0061     'legacy-hotel',
0062     CASE "role"::TEXT
0063       WHEN 'ADMIN' THEN 'HOTEL_OWNER'::"HotelRole"
0064       WHEN 'MANAGER' THEN 'MANAGER'::"HotelRole"
0065       WHEN 'RECEPTIONIST' THEN 'RECEPTIONIST'::"HotelRole"
0066       WHEN 'HOUSEKEEPER' THEN 'HOUSEKEEPER'::"HotelRole"
0067       WHEN 'WAITER' THEN 'WAITER'::"HotelRole"
0068       WHEN 'CASHIER' THEN 'CASHIER'::"HotelRole"
0069       WHEN 'ACCOUNTANT' THEN 'ACCOUNTANT'::"HotelRole"
0070       WHEN 'TECHNICIAN' THEN 'TECHNICIAN'::"HotelRole"
0071     END,
0072     'ACTIVE', "createdAt", CURRENT_TIMESTAMP
0073 FROM "User";
0074 ALTER TABLE "User" DROP COLUMN "role";
0075 DROP TYPE "RoleName";
0076 
0077 -- Add tenant ownership before introducing tenant-scoped constraints. The
0078 -- backfill is safe because this migration creates exactly one legacy tenant.
0079 ALTER TABLE "RoomType" ADD COLUMN "hotelId" TEXT;
0080 ALTER TABLE "Room" ADD COLUMN "hotelId" TEXT;
0081 ALTER TABLE "Guest" ADD COLUMN "hotelId" TEXT;
0082 ALTER TABLE "Reservation" ADD COLUMN "hotelId" TEXT;
0083 ALTER TABLE "Folio" ADD COLUMN "hotelId" TEXT;
0084 ALTER TABLE "PaymentMethod" ADD COLUMN "hotelId" TEXT;
0085 ALTER TABLE "Payment" ADD COLUMN "hotelId" TEXT;
0086 ALTER TABLE "HousekeepingTask" ADD COLUMN "hotelId" TEXT;
0087 ALTER TABLE "MaintenanceTicket" ADD COLUMN "hotelId" TEXT;
0088 ALTER TABLE "MenuCategory" ADD COLUMN "hotelId" TEXT;
0089 ALTER TABLE "MenuItem" ADD COLUMN "hotelId" TEXT;
0090 ALTER TABLE "Order" ADD COLUMN "hotelId" TEXT;
0091 ALTER TABLE "InventoryItem" ADD COLUMN "hotelId" TEXT;
0092 ALTER TABLE "StockMovement" ADD COLUMN "hotelId" TEXT;
0093 ALTER TABLE "Purchase" ADD COLUMN "hotelId" TEXT;
0094 ALTER TABLE "Wastage" ADD COLUMN "hotelId" TEXT;
0095 ALTER TABLE "Expense" ADD COLUMN "hotelId" TEXT;
0096 ALTER TABLE "Notification" ADD COLUMN "hotelId" TEXT;
0097 ALTER TABLE "AuditLog" ADD COLUMN "hotelId" TEXT;
0098 
0099 UPDATE "RoomType" SET "hotelId" = 'legacy-hotel';
0100 UPDATE "Room" SET "hotelId" = 'legacy-hotel';
0101 UPDATE "Guest" SET "hotelId" = 'legacy-hotel';
0102 UPDATE "Reservation" SET "hotelId" = 'legacy-hotel';
0103 UPDATE "Folio" SET "hotelId" = 'legacy-hotel';
0104 UPDATE "PaymentMethod" SET "hotelId" = 'legacy-hotel';
0105 UPDATE "Payment" SET "hotelId" = 'legacy-hotel';
0106 UPDATE "HousekeepingTask" SET "hotelId" = 'legacy-hotel';
0107 UPDATE "MaintenanceTicket" SET "hotelId" = 'legacy-hotel';
0108 UPDATE "MenuCategory" SET "hotelId" = 'legacy-hotel';
0109 UPDATE "MenuItem" SET "hotelId" = 'legacy-hotel';
0110 UPDATE "Order" SET "hotelId" = 'legacy-hotel';
0111 UPDATE "InventoryItem" SET "hotelId" = 'legacy-hotel';
0112 UPDATE "StockMovement" SET "hotelId" = 'legacy-hotel';
0113 UPDATE "Purchase" SET "hotelId" = 'legacy-hotel';
0114 UPDATE "Wastage" SET "hotelId" = 'legacy-hotel';
0115 UPDATE "Expense" SET "hotelId" = 'legacy-hotel';
0116 UPDATE "Notification" SET "hotelId" = 'legacy-hotel';
0117 UPDATE "AuditLog" SET "hotelId" = 'legacy-hotel';
0118 
0119 ALTER TABLE "RoomType" ALTER COLUMN "hotelId" SET NOT NULL;
0120 ALTER TABLE "Room" ALTER COLUMN "hotelId" SET NOT NULL;
0121 ALTER TABLE "Guest" ALTER COLUMN "hotelId" SET NOT NULL;
0122 ALTER TABLE "Reservation" ALTER COLUMN "hotelId" SET NOT NULL;
0123 ALTER TABLE "Folio" ALTER COLUMN "hotelId" SET NOT NULL;
0124 ALTER TABLE "PaymentMethod" ALTER COLUMN "hotelId" SET NOT NULL;
0125 ALTER TABLE "Payment" ALTER COLUMN "hotelId" SET NOT NULL;
0126 ALTER TABLE "HousekeepingTask" ALTER COLUMN "hotelId" SET NOT NULL;
0127 ALTER TABLE "MaintenanceTicket" ALTER COLUMN "hotelId" SET NOT NULL;
0128 ALTER TABLE "MenuCategory" ALTER COLUMN "hotelId" SET NOT NULL;
0129 ALTER TABLE "MenuItem" ALTER COLUMN "hotelId" SET NOT NULL;
0130 ALTER TABLE "Order" ALTER COLUMN "hotelId" SET NOT NULL;
0131 ALTER TABLE "InventoryItem" ALTER COLUMN "hotelId" SET NOT NULL;
0132 ALTER TABLE "StockMovement" ALTER COLUMN "hotelId" SET NOT NULL;
0133 ALTER TABLE "Purchase" ALTER COLUMN "hotelId" SET NOT NULL;
0134 ALTER TABLE "Wastage" ALTER COLUMN "hotelId" SET NOT NULL;
0135 ALTER TABLE "Expense" ALTER COLUMN "hotelId" SET NOT NULL;
0136 ALTER TABLE "Notification" ALTER COLUMN "hotelId" SET NOT NULL;
0137 
0138 -- Redesign notifications and audit records without discarding their history.
0139 ALTER TABLE "Notification" ADD COLUMN "userId" TEXT;
0140 ALTER TABLE "Notification" ADD COLUMN "type" "NotificationType" NOT NULL DEFAULT 'SYSTEM';
0141 ALTER TABLE "Notification" RENAME COLUMN "body" TO "message";
0142 UPDATE "Notification" SET "message" = '' WHERE "message" IS NULL;
0143 ALTER TABLE "Notification" ALTER COLUMN "message" SET NOT NULL;
0144 
0145 ALTER TABLE "AuditLog" ADD COLUMN "entity" TEXT;
0146 ALTER TABLE "AuditLog" ADD COLUMN "metadata" JSONB;
0147 ALTER TABLE "AuditLog" ADD COLUMN "ipAddress" TEXT;
0148 UPDATE "AuditLog"
0149 SET "entity" = COALESCE("entityType", 'System'),
0150     "metadata" = NULLIF(
0151       jsonb_strip_nulls(jsonb_build_object('before', "before", 'after', "after", 'reason', "reason")),
0152       '{}'::JSONB
0153     );
0154 ALTER TABLE "AuditLog" ALTER COLUMN "entity" SET NOT NULL;
0155 ALTER TABLE "AuditLog" ALTER COLUMN "userId" DROP NOT NULL;
0156 ALTER TABLE "AuditLog" DROP COLUMN "entityType";
0157 ALTER TABLE "AuditLog" DROP COLUMN "before";
0158 ALTER TABLE "AuditLog" DROP COLUMN "after";
0159 ALTER TABLE "AuditLog" DROP COLUMN "reason";
0160 
0161 -- A category can share a label with another tenant, but duplicate labels in
0162 -- this one legacy tenant cannot satisfy the target tenant-scoped unique key.
0163 WITH ranked_categories AS (
0164   SELECT "id", FIRST_VALUE("id") OVER (PARTITION BY "name" ORDER BY "id") AS "keepId",
0165          ROW_NUMBER() OVER (PARTITION BY "name" ORDER BY "id") AS "ordinal"
0166   FROM "MenuCategory"
0167 )
0168 UPDATE "MenuItem" AS item
0169 SET "categoryId" = ranked_categories."keepId"
0170 FROM ranked_categories
0171 WHERE ranked_categories."ordinal" > 1 AND item."categoryId" = ranked_categories."id";
0172 WITH ranked_categories AS (
0173   SELECT "id", ROW_NUMBER() OVER (PARTITION BY "name" ORDER BY "id") AS "ordinal"
0174   FROM "MenuCategory"
0175 )
0176 DELETE FROM "MenuCategory" AS category
0177 USING ranked_categories
0178 WHERE category."id" = ranked_categories."id" AND ranked_categories."ordinal" > 1;
0179 
0180 -- Remove the former global uniqueness and non-tenant dashboard indexes. The
0181 -- tenant-scoped replacements below retain the uniqueness guarantees.
0182 DROP INDEX "Room_number_key";
0183 DROP INDEX "Reservation_code_key";
0184 DROP INDEX "PaymentMethod_name_key";
0185 DROP INDEX "InventoryItem_sku_key";
0186 DROP INDEX "Reservation_status_checkInDate_idx";
0187 DROP INDEX "Reservation_status_checkOutDate_idx";
0188 DROP INDEX "Folio_isClosed_idx";
0189 DROP INDEX "Folio_reservationId_idx";
0190 DROP INDEX "MenuItem_categoryId_isActive_idx";
0191 
0192 -- Composite target keys allow tenant ID to participate in cross-table FKs.
0193 CREATE UNIQUE INDEX "RoomType_id_hotelId_key" ON "RoomType"("id", "hotelId");
0194 CREATE UNIQUE INDEX "Room_id_hotelId_key" ON "Room"("id", "hotelId");
0195 CREATE UNIQUE INDEX "Room_hotelId_number_key" ON "Room"("hotelId", "number");
0196 CREATE UNIQUE INDEX "Guest_id_hotelId_key" ON "Guest"("id", "hotelId");
0197 CREATE UNIQUE INDEX "Reservation_hotelId_code_key" ON "Reservation"("hotelId", "code");
0198 CREATE UNIQUE INDEX "Reservation_id_hotelId_key" ON "Reservation"("id", "hotelId");
0199 CREATE UNIQUE INDEX "Folio_id_hotelId_key" ON "Folio"("id", "hotelId");
0200 CREATE UNIQUE INDEX "PaymentMethod_hotelId_name_key" ON "PaymentMethod"("hotelId", "name");
0201 CREATE UNIQUE INDEX "PaymentMethod_id_hotelId_key" ON "PaymentMethod"("id", "hotelId");
0202 CREATE UNIQUE INDEX "Payment_id_hotelId_key" ON "Payment"("id", "hotelId");
0203 CREATE UNIQUE INDEX "MenuCategory_hotelId_name_key" ON "MenuCategory"("hotelId", "name");
0204 CREATE UNIQUE INDEX "MenuCategory_id_hotelId_key" ON "MenuCategory"("id", "hotelId");
0205 CREATE UNIQUE INDEX "MenuItem_id_hotelId_key" ON "MenuItem"("id", "hotelId");
0206 CREATE UNIQUE INDEX "Order_id_hotelId_key" ON "Order"("id", "hotelId");
0207 CREATE UNIQUE INDEX "InventoryItem_hotelId_sku_key" ON "InventoryItem"("hotelId", "sku");
0208 CREATE UNIQUE INDEX "InventoryItem_id_hotelId_key" ON "InventoryItem"("id", "hotelId");
0209 
0210 CREATE INDEX "RoomType_hotelId_idx" ON "RoomType"("hotelId");
0211 CREATE INDEX "Room_hotelId_status_idx" ON "Room"("hotelId", "status");
0212 CREATE INDEX "Room_hotelId_isActive_idx" ON "Room"("hotelId", "isActive");
0213 CREATE INDEX "Guest_hotelId_fullName_idx" ON "Guest"("hotelId", "fullName");
0214 CREATE INDEX "Guest_hotelId_isArchived_idx" ON "Guest"("hotelId", "isArchived");
0215 CREATE INDEX "Reservation_hotelId_checkInDate_idx" ON "Reservation"("hotelId", "checkInDate");
0216 CREATE INDEX "Reservation_hotelId_checkOutDate_idx" ON "Reservation"("hotelId", "checkOutDate");
0217 CREATE INDEX "Reservation_hotelId_status_idx" ON "Reservation"("hotelId", "status");
0218 CREATE INDEX "Folio_hotelId_isClosed_idx" ON "Folio"("hotelId", "isClosed");
0219 CREATE INDEX "Folio_hotelId_reservationId_idx" ON "Folio"("hotelId", "reservationId");
0220 CREATE INDEX "FolioItem_folioId_type_idx" ON "FolioItem"("folioId", "type");
0221 CREATE INDEX "PaymentMethod_hotelId_isActive_idx" ON "PaymentMethod"("hotelId", "isActive");
0222 CREATE INDEX "Payment_hotelId_createdAt_idx" ON "Payment"("hotelId", "createdAt");
0223 CREATE INDEX "Payment_hotelId_folioId_idx" ON "Payment"("hotelId", "folioId");
0224 CREATE INDEX "HousekeepingTask_hotelId_status_idx" ON "HousekeepingTask"("hotelId", "status");
0225 CREATE INDEX "HousekeepingTask_hotelId_roomId_idx" ON "HousekeepingTask"("hotelId", "roomId");
0226 CREATE INDEX "MaintenanceTicket_hotelId_status_idx" ON "MaintenanceTicket"("hotelId", "status");
0227 CREATE INDEX "MaintenanceTicket_hotelId_roomId_idx" ON "MaintenanceTicket"("hotelId", "roomId");
0228 CREATE INDEX "MenuCategory_hotelId_idx" ON "MenuCategory"("hotelId");
0229 CREATE INDEX "MenuItem_hotelId_categoryId_isActive_idx" ON "MenuItem"("hotelId", "categoryId", "isActive");
0230 CREATE INDEX "MenuItem_hotelId_isActive_idx" ON "MenuItem"("hotelId", "isActive");
0231 CREATE INDEX "Order_hotelId_createdAt_idx" ON "Order"("hotelId", "createdAt");
0232 CREATE INDEX "Order_hotelId_folioId_idx" ON "Order"("hotelId", "folioId");
0233 CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");
0234 CREATE INDEX "InventoryItem_hotelId_category_idx" ON "InventoryItem"("hotelId", "category");
0235 CREATE INDEX "InventoryItem_hotelId_isActive_idx" ON "InventoryItem"("hotelId", "isActive");
0236 CREATE INDEX "StockMovement_hotelId_createdAt_idx" ON "StockMovement"("hotelId", "createdAt");
0237 CREATE INDEX "StockMovement_hotelId_inventoryItemId_idx" ON "StockMovement"("hotelId", "inventoryItemId");
0238 CREATE INDEX "Purchase_hotelId_purchaseDate_idx" ON "Purchase"("hotelId", "purchaseDate");
0239 CREATE INDEX "Purchase_hotelId_inventoryItemId_idx" ON "Purchase"("hotelId", "inventoryItemId");
0240 CREATE INDEX "Wastage_hotelId_createdAt_idx" ON "Wastage"("hotelId", "createdAt");
0241 CREATE INDEX "Wastage_hotelId_inventoryItemId_idx" ON "Wastage"("hotelId", "inventoryItemId");
0242 CREATE INDEX "Expense_hotelId_createdAt_idx" ON "Expense"("hotelId", "createdAt");
0243 CREATE INDEX "Expense_hotelId_status_idx" ON "Expense"("hotelId", "status");
0244 CREATE INDEX "Notification_hotelId_isRead_idx" ON "Notification"("hotelId", "isRead");
0245 CREATE INDEX "Notification_hotelId_userId_isRead_idx" ON "Notification"("hotelId", "userId", "isRead");
0246 CREATE INDEX "Notification_hotelId_createdAt_idx" ON "Notification"("hotelId", "createdAt");
0247 CREATE INDEX "AuditLog_hotelId_createdAt_idx" ON "AuditLog"("hotelId", "createdAt");
0248 CREATE INDEX "AuditLog_hotelId_entity_entityId_idx" ON "AuditLog"("hotelId", "entity", "entityId");
0249 
0250 -- Replace foreign keys whose target now includes tenant ownership. Existing
0251 -- user-only relations (creator, cashier, assignee, etc.) remain intact.
0252 ALTER TABLE "Room" DROP CONSTRAINT "Room_roomTypeId_fkey";
0253 ALTER TABLE "Room" ADD CONSTRAINT "Room_roomTypeId_hotelId_fkey"
0254   FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0255 
0256 ALTER TABLE "Reservation" DROP CONSTRAINT "Reservation_guestId_fkey";
0257 ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_guestId_hotelId_fkey"
0258   FOREIGN KEY ("guestId", "hotelId") REFERENCES "Guest"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0259 
0260 ALTER TABLE "ReservationRoom" DROP CONSTRAINT "ReservationRoom_reservationId_fkey";
0261 ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_reservationId_fkey"
0262   FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0263 
0264 ALTER TABLE "Folio" DROP CONSTRAINT "Folio_guestId_fkey";
0265 ALTER TABLE "Folio" DROP CONSTRAINT "Folio_reservationId_fkey";
0266 ALTER TABLE "Folio" ADD CONSTRAINT "Folio_guestId_hotelId_fkey"
0267   FOREIGN KEY ("guestId", "hotelId") REFERENCES "Guest"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0268 ALTER TABLE "Folio" ADD CONSTRAINT "Folio_reservationId_hotelId_fkey"
0269   FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0270 
0271 ALTER TABLE "FolioItem" DROP CONSTRAINT "FolioItem_folioId_fkey";
0272 ALTER TABLE "FolioItem" ADD CONSTRAINT "FolioItem_folioId_fkey"
0273   FOREIGN KEY ("folioId") REFERENCES "Folio"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0274 
0275 ALTER TABLE "Payment" DROP CONSTRAINT "Payment_folioId_fkey";
0276 ALTER TABLE "Payment" DROP CONSTRAINT "Payment_paymentMethodId_fkey";
0277 ALTER TABLE "Payment" ADD CONSTRAINT "Payment_folioId_hotelId_fkey"
0278   FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0279 ALTER TABLE "Payment" ADD CONSTRAINT "Payment_paymentMethodId_hotelId_fkey"
0280   FOREIGN KEY ("paymentMethodId", "hotelId") REFERENCES "PaymentMethod"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0281 
0282 ALTER TABLE "HousekeepingTask" DROP CONSTRAINT "HousekeepingTask_roomId_fkey";
0283 ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_roomId_hotelId_fkey"
0284   FOREIGN KEY ("roomId", "hotelId") REFERENCES "Room"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0285 
0286 ALTER TABLE "MaintenanceTicket" DROP CONSTRAINT "MaintenanceTicket_roomId_fkey";
0287 ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_roomId_hotelId_fkey"
0288   FOREIGN KEY ("roomId", "hotelId") REFERENCES "Room"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0289 
0290 ALTER TABLE "MenuItem" DROP CONSTRAINT "MenuItem_categoryId_fkey";
0291 ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_categoryId_hotelId_fkey"
0292   FOREIGN KEY ("categoryId", "hotelId") REFERENCES "MenuCategory"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0293 
0294 ALTER TABLE "Order" DROP CONSTRAINT "Order_paymentMethodId_fkey";
0295 ALTER TABLE "Order" DROP CONSTRAINT "Order_folioId_fkey";
0296 ALTER TABLE "Order" ADD CONSTRAINT "Order_paymentMethodId_hotelId_fkey"
0297   FOREIGN KEY ("paymentMethodId", "hotelId") REFERENCES "PaymentMethod"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0298 ALTER TABLE "Order" ADD CONSTRAINT "Order_folioId_hotelId_fkey"
0299   FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0300 
0301 ALTER TABLE "OrderItem" DROP CONSTRAINT "OrderItem_orderId_fkey";
0302 ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey"
0303   FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0304 
0305 ALTER TABLE "StockMovement" DROP CONSTRAINT "StockMovement_inventoryItemId_fkey";
0306 ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_inventoryItemId_hotelId_fkey"
0307   FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0308 
0309 ALTER TABLE "Purchase" DROP CONSTRAINT "Purchase_inventoryItemId_fkey";
0310 ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_inventoryItemId_hotelId_fkey"
0311   FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0312 
0313 ALTER TABLE "Wastage" DROP CONSTRAINT "Wastage_inventoryItemId_fkey";
0314 ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_inventoryItemId_hotelId_fkey"
0315   FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0316 
0317 ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_userId_fkey";
0318 ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey"
0319   FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
0320 
0321 -- Tenant ownership FKs. All required tenant columns were backfilled above.
0322 ALTER TABLE "HotelMembership" ADD CONSTRAINT "HotelMembership_userId_fkey"
0323   FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0324 ALTER TABLE "HotelMembership" ADD CONSTRAINT "HotelMembership_hotelId_fkey"
0325   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0326 ALTER TABLE "RoomType" ADD CONSTRAINT "RoomType_hotelId_fkey"
0327   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0328 ALTER TABLE "Room" ADD CONSTRAINT "Room_hotelId_fkey"
0329   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0330 ALTER TABLE "Guest" ADD CONSTRAINT "Guest_hotelId_fkey"
0331   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0332 ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_hotelId_fkey"
0333   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0334 ALTER TABLE "Folio" ADD CONSTRAINT "Folio_hotelId_fkey"
0335   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0336 ALTER TABLE "PaymentMethod" ADD CONSTRAINT "PaymentMethod_hotelId_fkey"
0337   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0338 ALTER TABLE "Payment" ADD CONSTRAINT "Payment_hotelId_fkey"
0339   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0340 ALTER TABLE "HousekeepingTask" ADD CONSTRAINT "HousekeepingTask_hotelId_fkey"
0341   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0342 ALTER TABLE "MaintenanceTicket" ADD CONSTRAINT "MaintenanceTicket_hotelId_fkey"
0343   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0344 ALTER TABLE "MenuCategory" ADD CONSTRAINT "MenuCategory_hotelId_fkey"
0345   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0346 ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_hotelId_fkey"
0347   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0348 ALTER TABLE "Order" ADD CONSTRAINT "Order_hotelId_fkey"
0349   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0350 ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_hotelId_fkey"
0351   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0352 ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_hotelId_fkey"
0353   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0354 ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_hotelId_fkey"
0355   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0356 ALTER TABLE "Wastage" ADD CONSTRAINT "Wastage_hotelId_fkey"
0357   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0358 ALTER TABLE "Expense" ADD CONSTRAINT "Expense_hotelId_fkey"
0359   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0360 ALTER TABLE "Notification" ADD CONSTRAINT "Notification_hotelId_fkey"
0361   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0362 ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey"
0363   FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0364 ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_hotelId_fkey"
0365   FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

### 14. `prisma/migrations/20261012063000_add_payment_idempotency_key/migration.sql`

```text
0001 -- AlterTable
0002 ALTER TABLE "Payment" ADD COLUMN "idempotencyKey" TEXT;
0003 
0004 -- CreateIndex
0005 CREATE UNIQUE INDEX "Payment_hotelId_idempotencyKey_key" ON "Payment"("hotelId", "idempotencyKey");
```

### 15. `prisma/migrations/20261014020000_add_payment_request_fingerprint/migration.sql`

```text
0001 -- AlterTable
0002 ALTER TABLE "Payment" ADD COLUMN "requestFingerprint" TEXT;
```

### 16. `prisma/migrations/20261019000000_add_saas_subscription/migration.sql`

```text
0001 -- CreateEnum
0002 CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED');
0003 
0004 -- CreateEnum
0005 CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY', 'YEARLY');
0006 
0007 -- CreateTable
0008 CREATE TABLE "Subscription" (
0009     "id" TEXT NOT NULL,
0010     "hotelId" TEXT NOT NULL,
0011     "planId" TEXT NOT NULL DEFAULT 'STARTER',
0012     "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIALING',
0013     "trialStartsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0014     "trialEndsAt" TIMESTAMP(3),
0015     "currentPeriodStartsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0016     "currentPeriodEndsAt" TIMESTAMP(3),
0017     "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
0018     "canceledAt" TIMESTAMP(3),
0019     "suspendedAt" TIMESTAMP(3),
0020     "suspensionReason" TEXT,
0021     "billingInterval" "BillingInterval" NOT NULL DEFAULT 'MONTHLY',
0022     "amount" DECIMAL(10,2) NOT NULL DEFAULT 0.00,
0023     "currency" TEXT NOT NULL DEFAULT 'KES',
0024     "metadata" JSONB,
0025     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0026     "updatedAt" TIMESTAMP(3) NOT NULL,
0027 
0028     CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
0029 );
0030 
0031 -- CreateIndex
0032 CREATE UNIQUE INDEX "Subscription_hotelId_key" ON "Subscription"("hotelId");
0033 
0034 -- CreateIndex
0035 CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");
0036 
0037 -- CreateIndex
0038 CREATE INDEX "Subscription_planId_idx" ON "Subscription"("planId");
0039 
0040 -- CreateIndex
0041 CREATE INDEX "Subscription_trialEndsAt_idx" ON "Subscription"("trialEndsAt");
0042 
0043 -- CreateIndex
0044 CREATE INDEX "Subscription_currentPeriodEndsAt_idx" ON "Subscription"("currentPeriodEndsAt");
0045 
0046 -- AddForeignKey
0047 ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

### 17. `prisma/migrations/20261027100000_add_membership_department/migration.sql`

```text
0001 -- Department is hotel-specific staff metadata, not a global user profile field.
0002 -- Add it as nullable; keep User.department for compatibility during transition.
0003 ALTER TABLE "HotelMembership" ADD COLUMN "department" TEXT;
0004 
0005 -- A legacy user department is unambiguous only when the user has exactly one
0006 -- hotel membership. Leave multi-hotel memberships NULL rather than guessing.
0007 UPDATE "HotelMembership" AS membership
0008 SET "department" = staff."department"
0009 FROM "User" AS staff
0010 WHERE staff."id" = membership."userId"
0011   AND staff."department" IS NOT NULL
0012   AND membership."department" IS NULL
0013   AND (
0014     SELECT COUNT(*)
0015     FROM "HotelMembership" AS membership_count
0016     WHERE membership_count."userId" = membership."userId"
0017   ) = 1;
```

### 18. `prisma/migrations/20261029120000_add_pos_charge_to_room_idempotency/migration.sql`

```text
0001 -- Restaurant charge-to-room idempotency.
0002 --
0003 -- A room charge settles no money: it creates an OPEN order, a folio item and a
0004 -- guest balance, so it must never be recorded as a Payment. `Order` is the
0005 -- durable record of the sale, therefore the retry identity lives on `Order`.
0006 --
0007 -- The three columns stay nullable so every historical order and every
0008 -- non-idempotent order stays valid. PostgreSQL treats NULLs as distinct in a
0009 -- unique index, so rows without a key never collide.
0010 --
0011 -- Safe on a populated table: the columns are new, so no backfill, rewrite or
0012 -- duplicate check is required before the unique index is created.
0013 --
0014 -- Re-runnable: every statement is guarded with IF NOT EXISTS or an explicit
0015 -- catalog check, so a deploy that dies half-way can be retried without manual
0016 -- repair. Nothing here deletes or rewrites existing rows.
0017 
0018 ALTER TABLE "Order"
0019   ADD COLUMN IF NOT EXISTS "idempotencyOperation" TEXT,
0020   ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT,
0021   ADD COLUMN IF NOT EXISTS "requestFingerprint" TEXT;
0022 
0023 -- Prisma: @@unique([hotelId, idempotencyOperation, idempotencyKey])
0024 -- Operations are namespaced per hotel, so the same client key can be reused by
0025 -- another hotel or another operation without colliding.
0026 CREATE UNIQUE INDEX IF NOT EXISTS "Order_hotelId_idempotencyOperation_idempotencyKey_key"
0027   ON "Order"("hotelId", "idempotencyOperation", "idempotencyKey");
0028 
0029 -- The API always writes the triple together (see
0030 -- app/api/restaurant/charge-to-room/route.ts). Enforce that invariant in the
0031 -- database rather than trusting every future writer: a partially populated
0032 -- tuple would silently weaken the unique guard because NULLs are distinct.
0033 -- Prisma does not model CHECK constraints, so this is invisible to the
0034 -- generated client but is still enforced by PostgreSQL.
0035 DO $order_idempotency_check$
0036 BEGIN
0037   IF NOT EXISTS (
0038     SELECT 1 FROM pg_constraint
0039     WHERE conname = 'Order_idempotency_triple_check'
0040       AND conrelid = '"Order"'::regclass
0041   ) THEN
0042     ALTER TABLE "Order"
0043       ADD CONSTRAINT "Order_idempotency_triple_check" CHECK (
0044         (
0045           "idempotencyOperation" IS NULL
0046           AND "idempotencyKey" IS NULL
0047           AND "requestFingerprint" IS NULL
0048         )
0049         OR (
0050           "idempotencyOperation" IS NOT NULL
0051           AND "idempotencyKey" IS NOT NULL
0052           AND "requestFingerprint" IS NOT NULL
0053           AND btrim("idempotencyOperation") <> ''
0054           AND btrim("idempotencyKey") <> ''
0055           AND btrim("requestFingerprint") <> ''
0056         )
0057       );
0058   END IF;
0059 END
0060 $order_idempotency_check$;
```

### 19. `prisma/migrations/20261029130000_add_tenant_composite_join_fks/migration.sql`

```text
0001 -- Tenant-scoped composite join keys.
0002 --
0003 -- ReservationRoom, Recipe, RecipeIngredient and OrderItem are join/dependent
0004 -- rows whose tenant was previously implied by their parent. Single-column
0005 -- foreign keys prove the parent exists but not that both parents agree on the
0006 -- tenant, so a cross-tenant link could be created even though every individual
0007 -- reference was valid. This migration copies the tenant key from the
0008 -- authoritative parent and then replaces the single-column foreign keys with
0009 -- composite (id, hotelId) foreign keys so PostgreSQL rejects such links.
0010 --
0011 -- Fail-closed by design: every data precondition runs BEFORE the first DDL
0012 -- statement. A conflicted database is left untouched and the deploy aborts
0013 -- with an actionable message instead of the migration silently "repairing"
0014 -- data.
0015 --
0016 -- Re-runnable: columns, indexes, constraints and foreign keys are guarded, and
0017 -- the backfills are idempotent. If a deploy is interrupted half-way, fixing the
0018 -- reported problem and re-running this file converges on the same schema. The
0019 -- guards do not weaken the prechecks: a conflicting row still aborts the run.
0020 --
0021 -- Deployment note: the added tenant columns are NOT NULL, so application writers
0022 -- must be paused (or already be the version that supplies hotelId) across the
0023 -- deploy. See docs/migration-strategy.md.
0024 
0025 -- ---------------------------------------------------------------------------
0026 -- Prechecks
0027 -- ---------------------------------------------------------------------------
0028 
0029 DO $reservation_room_precheck$
0030 DECLARE
0031   cross_tenant bigint;
0032   orphaned bigint;
0033 BEGIN
0034   SELECT count(*) INTO cross_tenant
0035   FROM "ReservationRoom" rr
0036   JOIN "Reservation" r ON r."id" = rr."reservationId"
0037   JOIN "Room" rm ON rm."id" = rr."roomId"
0038   WHERE r."hotelId" <> rm."hotelId";
0039 
0040   IF cross_tenant > 0 THEN
0041     RAISE EXCEPTION 'Tenant-integrity precheck failed: ReservationRoom has % row(s) whose reservation and room belong to different hotels', cross_tenant
0042       USING HINT = 'Resolve or remove each conflicting link with owner approval, then re-run this migration. Nothing was changed.';
0043   END IF;
0044 
0045   SELECT count(*) INTO orphaned
0046   FROM "ReservationRoom" rr
0047   LEFT JOIN "Reservation" r ON r."id" = rr."reservationId"
0048   LEFT JOIN "Room" rm ON rm."id" = rr."roomId"
0049   WHERE r."id" IS NULL OR rm."id" IS NULL;
0050 
0051   IF orphaned > 0 THEN
0052     RAISE EXCEPTION 'Tenant-integrity precheck failed: ReservationRoom has % row(s) with a missing reservation or room', orphaned
0053       USING HINT = 'Nothing was changed. Restore the referenced rows or delete the orphaned links first.';
0054   END IF;
0055 END
0056 $reservation_room_precheck$;
0057 
0058 DO $recipe_ingredient_precheck$
0059 DECLARE
0060   cross_tenant bigint;
0061   orphaned bigint;
0062 BEGIN
0063   SELECT count(*) INTO cross_tenant
0064   FROM "RecipeIngredient" ri
0065   JOIN "Recipe" rec ON rec."id" = ri."recipeId"
0066   JOIN "MenuItem" mi ON mi."id" = rec."menuItemId"
0067   JOIN "InventoryItem" ii ON ii."id" = ri."inventoryItemId"
0068   WHERE mi."hotelId" <> ii."hotelId";
0069 
0070   IF cross_tenant > 0 THEN
0071     RAISE EXCEPTION 'Tenant-integrity precheck failed: RecipeIngredient has % row(s) whose recipe and inventory item belong to different hotels', cross_tenant
0072       USING HINT = 'Resolve or remove each conflicting ingredient with owner approval, then re-run this migration. Nothing was changed.';
0073   END IF;
0074 
0075   SELECT count(*) INTO orphaned
0076   FROM "RecipeIngredient" ri
0077   LEFT JOIN "Recipe" rec ON rec."id" = ri."recipeId"
0078   LEFT JOIN "MenuItem" mi ON mi."id" = rec."menuItemId"
0079   LEFT JOIN "InventoryItem" ii ON ii."id" = ri."inventoryItemId"
0080   WHERE rec."id" IS NULL OR mi."id" IS NULL OR ii."id" IS NULL;
0081 
0082   IF orphaned > 0 THEN
0083     RAISE EXCEPTION 'Tenant-integrity precheck failed: RecipeIngredient has % row(s) with a missing recipe, menu item or inventory item', orphaned
0084       USING HINT = 'Nothing was changed. Restore the referenced rows or delete the orphaned ingredients first.';
0085   END IF;
0086 END
0087 $recipe_ingredient_precheck$;
0088 
0089 -- OrderItem.menuItemId has no foreign key before this migration, so this is the
0090 -- only guard against dangling as well as cross-tenant menu references.
0091 DO $order_item_precheck$
0092 DECLARE
0093   missing_menu_items bigint;
0094   cross_tenant bigint;
0095   orphaned_orders bigint;
0096 BEGIN
0097   SELECT count(*) INTO orphaned_orders
0098   FROM "OrderItem" oi
0099   LEFT JOIN "Order" o ON o."id" = oi."orderId"
0100   WHERE o."id" IS NULL;
0101 
0102   IF orphaned_orders > 0 THEN
0103     RAISE EXCEPTION 'Tenant-integrity precheck failed: OrderItem has % row(s) with a missing order', orphaned_orders
0104       USING HINT = 'Nothing was changed. Restore the referenced order or delete the orphaned lines first.';
0105   END IF;
0106 
0107   SELECT
0108     count(*) FILTER (WHERE mi."id" IS NULL),
0109     count(*) FILTER (WHERE mi."id" IS NOT NULL AND mi."hotelId" <> o."hotelId")
0110   INTO missing_menu_items, cross_tenant
0111   FROM "OrderItem" oi
0112   JOIN "Order" o ON o."id" = oi."orderId"
0113   LEFT JOIN "MenuItem" mi ON mi."id" = oi."menuItemId"
0114   WHERE oi."menuItemId" IS NOT NULL;
0115 
0116   IF missing_menu_items > 0 THEN
0117     RAISE EXCEPTION 'Tenant-integrity precheck failed: OrderItem has % row(s) referencing a menu item that no longer exists', missing_menu_items
0118       USING HINT = 'Nothing was changed. Restore the menu item or clear the reference before re-running.';
0119   END IF;
0120 
0121   IF cross_tenant > 0 THEN
0122     RAISE EXCEPTION 'Tenant-integrity precheck failed: OrderItem has % row(s) referencing another hotel''s menu item', cross_tenant
0123       USING HINT = 'Resolve or remove each conflicting line with owner approval, then re-run this migration. Nothing was changed.';
0124   END IF;
0125 END
0126 $order_item_precheck$;
0127 
0128 -- ---------------------------------------------------------------------------
0129 -- ReservationRoom: tenant inherited from Reservation
0130 -- ---------------------------------------------------------------------------
0131 
0132 ALTER TABLE "ReservationRoom" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;
0133 
0134 -- Idempotent backfill: rows already carrying the correct tenant are untouched,
0135 -- and a row can never be moved to a different tenant by re-running this file.
0136 UPDATE "ReservationRoom" rr
0137 SET "hotelId" = r."hotelId"
0138 FROM "Reservation" r
0139 WHERE r."id" = rr."reservationId"
0140   AND rr."hotelId" IS DISTINCT FROM r."hotelId";
0141 
0142 ALTER TABLE "ReservationRoom" ALTER COLUMN "hotelId" SET NOT NULL;
0143 
0144 CREATE INDEX IF NOT EXISTS "ReservationRoom_hotelId_idx" ON "ReservationRoom"("hotelId");
0145 -- Child-side index for the (roomId, hotelId) reference: without it every parent
0146 -- Room delete/update scans the whole join table for dependent rows.
0147 CREATE INDEX IF NOT EXISTS "ReservationRoom_roomId_hotelId_idx" ON "ReservationRoom"("roomId", "hotelId");
0148 
0149 ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_reservationId_fkey";
0150 ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_roomId_fkey";
0151 ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_reservationId_hotelId_fkey";
0152 ALTER TABLE "ReservationRoom" DROP CONSTRAINT IF EXISTS "ReservationRoom_roomId_hotelId_fkey";
0153 ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_reservationId_hotelId_fkey"
0154   FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0155 ALTER TABLE "ReservationRoom" ADD CONSTRAINT "ReservationRoom_roomId_hotelId_fkey"
0156   FOREIGN KEY ("roomId", "hotelId") REFERENCES "Room"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0157 
0158 -- ---------------------------------------------------------------------------
0159 -- Recipe: tenant inherited from MenuItem
0160 -- ---------------------------------------------------------------------------
0161 
0162 ALTER TABLE "Recipe" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;
0163 
0164 UPDATE "Recipe" rec
0165 SET "hotelId" = mi."hotelId"
0166 FROM "MenuItem" mi
0167 WHERE mi."id" = rec."menuItemId"
0168   AND rec."hotelId" IS DISTINCT FROM mi."hotelId";
0169 
0170 ALTER TABLE "Recipe" ALTER COLUMN "hotelId" SET NOT NULL;
0171 
0172 -- Referenced by the RecipeIngredient composite foreign key below.
0173 CREATE UNIQUE INDEX IF NOT EXISTS "Recipe_id_hotelId_key" ON "Recipe"("id", "hotelId");
0174 CREATE UNIQUE INDEX IF NOT EXISTS "Recipe_menuItemId_hotelId_key" ON "Recipe"("menuItemId", "hotelId");
0175 
0176 ALTER TABLE "Recipe" DROP CONSTRAINT IF EXISTS "Recipe_menuItemId_fkey";
0177 ALTER TABLE "Recipe" DROP CONSTRAINT IF EXISTS "Recipe_menuItemId_hotelId_fkey";
0178 ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_menuItemId_hotelId_fkey"
0179   FOREIGN KEY ("menuItemId", "hotelId") REFERENCES "MenuItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0180 
0181 -- ---------------------------------------------------------------------------
0182 -- RecipeIngredient: tenant inherited from Recipe
0183 -- ---------------------------------------------------------------------------
0184 
0185 ALTER TABLE "RecipeIngredient" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;
0186 
0187 UPDATE "RecipeIngredient" ri
0188 SET "hotelId" = rec."hotelId"
0189 FROM "Recipe" rec
0190 WHERE rec."id" = ri."recipeId"
0191   AND ri."hotelId" IS DISTINCT FROM rec."hotelId";
0192 
0193 ALTER TABLE "RecipeIngredient" ALTER COLUMN "hotelId" SET NOT NULL;
0194 
0195 CREATE INDEX IF NOT EXISTS "RecipeIngredient_inventoryItemId_hotelId_idx"
0196   ON "RecipeIngredient"("inventoryItemId", "hotelId");
0197 
0198 ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_recipeId_fkey";
0199 ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_inventoryItemId_fkey";
0200 ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_recipeId_hotelId_fkey";
0201 ALTER TABLE "RecipeIngredient" DROP CONSTRAINT IF EXISTS "RecipeIngredient_inventoryItemId_hotelId_fkey";
0202 ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_recipeId_hotelId_fkey"
0203   FOREIGN KEY ("recipeId", "hotelId") REFERENCES "Recipe"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0204 ALTER TABLE "RecipeIngredient" ADD CONSTRAINT "RecipeIngredient_inventoryItemId_hotelId_fkey"
0205   FOREIGN KEY ("inventoryItemId", "hotelId") REFERENCES "InventoryItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0206 
0207 -- ---------------------------------------------------------------------------
0208 -- OrderItem: tenant inherited from Order
0209 -- ---------------------------------------------------------------------------
0210 
0211 ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "hotelId" TEXT;
0212 
0213 UPDATE "OrderItem" oi
0214 SET "hotelId" = o."hotelId"
0215 FROM "Order" o
0216 WHERE o."id" = oi."orderId"
0217   AND oi."hotelId" IS DISTINCT FROM o."hotelId";
0218 
0219 ALTER TABLE "OrderItem" ALTER COLUMN "hotelId" SET NOT NULL;
0220 
0221 -- menuItemId is nullable, so this index is only useful for rows that carry one.
0222 CREATE INDEX IF NOT EXISTS "OrderItem_menuItemId_hotelId_idx" ON "OrderItem"("menuItemId", "hotelId");
0223 
0224 ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_orderId_fkey";
0225 ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_orderId_hotelId_fkey";
0226 ALTER TABLE "OrderItem" DROP CONSTRAINT IF EXISTS "OrderItem_menuItemId_hotelId_fkey";
0227 ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_hotelId_fkey"
0228   FOREIGN KEY ("orderId", "hotelId") REFERENCES "Order"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
0229 ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_menuItemId_hotelId_fkey"
0230   FOREIGN KEY ("menuItemId", "hotelId") REFERENCES "MenuItem"("id", "hotelId") ON DELETE RESTRICT ON UPDATE CASCADE;
```

### 20. `prisma/migrations/20261031120000_add_pricing_engine/migration.sql`

```text
0001 -- Flexible multi-tenant pricing engine.
0002 --
0003 -- Additive only: every statement creates new objects. Nothing existing is
0004 -- dropped, renamed or rewritten, so existing room types, reservations, folios and
0005 -- reports keep their current data and behaviour. Hotels that do not configure the
0006 -- new tables stay on RoomType.baseRate (pricingModel = LEGACY_BASE_RATE).
0007 --
0008 -- Tenant isolation is enforced structurally: every pricing table carries hotelId,
0009 -- references to sibling pricing tables are COMPOSITE (id, hotelId) foreign keys,
0010 -- and uniqueness is scoped per hotel.
0011 
0012 -- Enums ---------------------------------------------------------------------
0013 CREATE TYPE "MealPlanPricingBasis" AS ENUM ('PER_PERSON_PER_NIGHT', 'PER_ROOM_PER_NIGHT', 'PER_PERSON_PER_STAY', 'PER_ROOM_PER_STAY');
0014 CREATE TYPE "RateAdjustmentKind" AS ENUM ('SEASONAL', 'WEEKEND');
0015 CREATE TYPE "RateAdjustmentType" AS ENUM ('PERCENT', 'FIXED_PER_NIGHT', 'SET_RATE');
0016 CREATE TYPE "ChildChargeType" AS ENUM ('FIXED_PER_NIGHT', 'PERCENT_OF_ADULT');
0017 CREATE TYPE "TaxBasis" AS ENUM ('PERCENT', 'FIXED');
0018 CREATE TYPE "TaxAppliesTo" AS ENUM ('ROOM', 'MEALS', 'ALL');
0019 CREATE TYPE "TaxChargeBasis" AS ENUM ('PER_NIGHT', 'PER_STAY', 'PER_PERSON_PER_NIGHT');
0020 CREATE TYPE "PricingModel" AS ENUM ('ROOM_TYPE_OCCUPANCY', 'LEGACY_BASE_RATE');
0021 
0022 -- Occupancy options ---------------------------------------------------------
0023 CREATE TABLE "OccupancyType" (
0024     "id" TEXT NOT NULL,
0025     "hotelId" TEXT NOT NULL,
0026     "name" TEXT NOT NULL,
0027     "description" TEXT,
0028     "minAdults" INTEGER NOT NULL DEFAULT 1,
0029     "maxAdults" INTEGER NOT NULL DEFAULT 4,
0030     "maxChildren" INTEGER NOT NULL DEFAULT 0,
0031     "sortOrder" INTEGER NOT NULL DEFAULT 0,
0032     "isActive" BOOLEAN NOT NULL DEFAULT true,
0033     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0034     "updatedAt" TIMESTAMP(3) NOT NULL,
0035     CONSTRAINT "OccupancyType_pkey" PRIMARY KEY ("id")
0036 );
0037 
0038 CREATE UNIQUE INDEX "OccupancyType_id_hotelId_key" ON "OccupancyType"("id", "hotelId");
0039 CREATE UNIQUE INDEX "OccupancyType_hotelId_name_key" ON "OccupancyType"("hotelId", "name");
0040 CREATE INDEX "OccupancyType_hotelId_isActive_idx" ON "OccupancyType"("hotelId", "isActive");
0041 
0042 ALTER TABLE "OccupancyType" ADD CONSTRAINT "OccupancyType_hotelId_fkey"
0043     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0044 
0045 -- Per-occupancy room rates --------------------------------------------------
0046 CREATE TABLE "RoomTypeOccupancy" (
0047     "id" TEXT NOT NULL,
0048     "hotelId" TEXT NOT NULL,
0049     "roomTypeId" TEXT NOT NULL,
0050     "occupancyTypeId" TEXT NOT NULL,
0051     "nightlyRate" DECIMAL(10,2) NOT NULL,
0052     "isActive" BOOLEAN NOT NULL DEFAULT true,
0053     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0054     "updatedAt" TIMESTAMP(3) NOT NULL,
0055     CONSTRAINT "RoomTypeOccupancy_pkey" PRIMARY KEY ("id"),
0056     -- A rate can never be negative; zero is rejected by the API where a positive
0057     -- rate is required, but is allowed here for "included" occupancies.
0058     CONSTRAINT "RoomTypeOccupancy_nightlyRate_nonnegative" CHECK ("nightlyRate" >= 0)
0059 );
0060 
0061 CREATE UNIQUE INDEX "RoomTypeOccupancy_roomTypeId_occupancyTypeId_key" ON "RoomTypeOccupancy"("roomTypeId", "occupancyTypeId");
0062 CREATE INDEX "RoomTypeOccupancy_hotelId_roomTypeId_idx" ON "RoomTypeOccupancy"("hotelId", "roomTypeId");
0063 CREATE INDEX "RoomTypeOccupancy_occupancyTypeId_hotelId_idx" ON "RoomTypeOccupancy"("occupancyTypeId", "hotelId");
0064 
0065 ALTER TABLE "RoomTypeOccupancy" ADD CONSTRAINT "RoomTypeOccupancy_hotelId_fkey"
0066     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0067 ALTER TABLE "RoomTypeOccupancy" ADD CONSTRAINT "RoomTypeOccupancy_roomTypeId_hotelId_fkey"
0068     FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0069 ALTER TABLE "RoomTypeOccupancy" ADD CONSTRAINT "RoomTypeOccupancy_occupancyTypeId_hotelId_fkey"
0070     FOREIGN KEY ("occupancyTypeId", "hotelId") REFERENCES "OccupancyType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0071 
0072 -- Meal plans ----------------------------------------------------------------
0073 CREATE TABLE "MealPlanConfig" (
0074     "id" TEXT NOT NULL,
0075     "hotelId" TEXT NOT NULL,
0076     "name" TEXT NOT NULL,
0077     "description" TEXT,
0078     "includedItems" TEXT[] DEFAULT ARRAY[]::TEXT[],
0079     "pricingBasis" "MealPlanPricingBasis" NOT NULL DEFAULT 'PER_PERSON_PER_NIGHT',
0080     "charge" DECIMAL(10,2) NOT NULL DEFAULT 0,
0081     "effectiveFrom" TIMESTAMP(3),
0082     "effectiveTo" TIMESTAMP(3),
0083     "sortOrder" INTEGER NOT NULL DEFAULT 0,
0084     "isActive" BOOLEAN NOT NULL DEFAULT true,
0085     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0086     "updatedAt" TIMESTAMP(3) NOT NULL,
0087     CONSTRAINT "MealPlanConfig_pkey" PRIMARY KEY ("id"),
0088     CONSTRAINT "MealPlanConfig_charge_nonnegative" CHECK ("charge" >= 0),
0089     CONSTRAINT "MealPlanConfig_effective_dates" CHECK (
0090         "effectiveFrom" IS NULL OR "effectiveTo" IS NULL OR "effectiveFrom" < "effectiveTo"
0091     )
0092 );
0093 
0094 CREATE UNIQUE INDEX "MealPlanConfig_id_hotelId_key" ON "MealPlanConfig"("id", "hotelId");
0095 CREATE UNIQUE INDEX "MealPlanConfig_hotelId_name_key" ON "MealPlanConfig"("hotelId", "name");
0096 CREATE INDEX "MealPlanConfig_hotelId_isActive_idx" ON "MealPlanConfig"("hotelId", "isActive");
0097 
0098 ALTER TABLE "MealPlanConfig" ADD CONSTRAINT "MealPlanConfig_hotelId_fkey"
0099     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0100 
0101 CREATE TABLE "MealPlanRoomType" (
0102     "id" TEXT NOT NULL,
0103     "hotelId" TEXT NOT NULL,
0104     "mealPlanId" TEXT NOT NULL,
0105     "roomTypeId" TEXT NOT NULL,
0106     CONSTRAINT "MealPlanRoomType_pkey" PRIMARY KEY ("id")
0107 );
0108 
0109 CREATE UNIQUE INDEX "MealPlanRoomType_mealPlanId_roomTypeId_key" ON "MealPlanRoomType"("mealPlanId", "roomTypeId");
0110 CREATE INDEX "MealPlanRoomType_hotelId_roomTypeId_idx" ON "MealPlanRoomType"("hotelId", "roomTypeId");
0111 
0112 ALTER TABLE "MealPlanRoomType" ADD CONSTRAINT "MealPlanRoomType_hotelId_fkey"
0113     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0114 ALTER TABLE "MealPlanRoomType" ADD CONSTRAINT "MealPlanRoomType_mealPlanId_hotelId_fkey"
0115     FOREIGN KEY ("mealPlanId", "hotelId") REFERENCES "MealPlanConfig"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0116 ALTER TABLE "MealPlanRoomType" ADD CONSTRAINT "MealPlanRoomType_roomTypeId_hotelId_fkey"
0117     FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0118 
0119 -- Seasonal / weekend adjustments -------------------------------------------
0120 CREATE TABLE "RateAdjustment" (
0121     "id" TEXT NOT NULL,
0122     "hotelId" TEXT NOT NULL,
0123     "roomTypeId" TEXT,
0124     "name" TEXT NOT NULL,
0125     "kind" "RateAdjustmentKind" NOT NULL,
0126     "adjustmentType" "RateAdjustmentType" NOT NULL,
0127     "amount" DECIMAL(10,2) NOT NULL,
0128     "daysOfWeek" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
0129     "startDate" TIMESTAMP(3),
0130     "endDate" TIMESTAMP(3),
0131     "priority" INTEGER NOT NULL DEFAULT 0,
0132     "isActive" BOOLEAN NOT NULL DEFAULT true,
0133     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0134     "updatedAt" TIMESTAMP(3) NOT NULL,
0135     CONSTRAINT "RateAdjustment_pkey" PRIMARY KEY ("id"),
0136     CONSTRAINT "RateAdjustment_date_range" CHECK (
0137         "startDate" IS NULL OR "endDate" IS NULL OR "startDate" <= "endDate"
0138     ),
0139     CONSTRAINT "RateAdjustment_days_of_week" CHECK (
0140         "daysOfWeek" <@ ARRAY[0,1,2,3,4,5,6]::INTEGER[]
0141     )
0142 );
0143 
0144 CREATE UNIQUE INDEX "RateAdjustment_id_hotelId_key" ON "RateAdjustment"("id", "hotelId");
0145 CREATE INDEX "RateAdjustment_hotelId_kind_isActive_idx" ON "RateAdjustment"("hotelId", "kind", "isActive");
0146 CREATE INDEX "RateAdjustment_hotelId_roomTypeId_idx" ON "RateAdjustment"("hotelId", "roomTypeId");
0147 
0148 ALTER TABLE "RateAdjustment" ADD CONSTRAINT "RateAdjustment_hotelId_fkey"
0149     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0150 ALTER TABLE "RateAdjustment" ADD CONSTRAINT "RateAdjustment_roomTypeId_hotelId_fkey"
0151     FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0152 
0153 -- Extra beds ----------------------------------------------------------------
0154 CREATE TABLE "ExtraBedRule" (
0155     "id" TEXT NOT NULL,
0156     "hotelId" TEXT NOT NULL,
0157     "roomTypeId" TEXT,
0158     "name" TEXT NOT NULL,
0159     "nightlyRate" DECIMAL(10,2) NOT NULL,
0160     "childRate" DECIMAL(10,2),
0161     "maxPerRoom" INTEGER NOT NULL DEFAULT 1,
0162     "isActive" BOOLEAN NOT NULL DEFAULT true,
0163     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0164     "updatedAt" TIMESTAMP(3) NOT NULL,
0165     CONSTRAINT "ExtraBedRule_pkey" PRIMARY KEY ("id"),
0166     CONSTRAINT "ExtraBedRule_nightlyRate_nonnegative" CHECK ("nightlyRate" >= 0),
0167     CONSTRAINT "ExtraBedRule_maxPerRoom_positive" CHECK ("maxPerRoom" > 0)
0168 );
0169 
0170 CREATE UNIQUE INDEX "ExtraBedRule_id_hotelId_key" ON "ExtraBedRule"("id", "hotelId");
0171 CREATE INDEX "ExtraBedRule_hotelId_isActive_idx" ON "ExtraBedRule"("hotelId", "isActive");
0172 
0173 ALTER TABLE "ExtraBedRule" ADD CONSTRAINT "ExtraBedRule_hotelId_fkey"
0174     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0175 ALTER TABLE "ExtraBedRule" ADD CONSTRAINT "ExtraBedRule_roomTypeId_hotelId_fkey"
0176     FOREIGN KEY ("roomTypeId", "hotelId") REFERENCES "RoomType"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0177 
0178 -- Child pricing -------------------------------------------------------------
0179 CREATE TABLE "ChildPricingRule" (
0180     "id" TEXT NOT NULL,
0181     "hotelId" TEXT NOT NULL,
0182     "name" TEXT NOT NULL,
0183     "minAge" INTEGER NOT NULL DEFAULT 0,
0184     "maxAge" INTEGER NOT NULL DEFAULT 12,
0185     "chargeType" "ChildChargeType" NOT NULL DEFAULT 'FIXED_PER_NIGHT',
0186     "amount" DECIMAL(10,2) NOT NULL,
0187     "isActive" BOOLEAN NOT NULL DEFAULT true,
0188     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0189     "updatedAt" TIMESTAMP(3) NOT NULL,
0190     CONSTRAINT "ChildPricingRule_pkey" PRIMARY KEY ("id"),
0191     CONSTRAINT "ChildPricingRule_age_band" CHECK ("minAge" >= 0 AND "maxAge" >= "minAge"),
0192     CONSTRAINT "ChildPricingRule_amount_nonnegative" CHECK ("amount" >= 0)
0193 );
0194 
0195 CREATE UNIQUE INDEX "ChildPricingRule_id_hotelId_key" ON "ChildPricingRule"("id", "hotelId");
0196 CREATE INDEX "ChildPricingRule_hotelId_isActive_idx" ON "ChildPricingRule"("hotelId", "isActive");
0197 
0198 ALTER TABLE "ChildPricingRule" ADD CONSTRAINT "ChildPricingRule_hotelId_fkey"
0199     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0200 
0201 -- Taxes and service charges ------------------------------------------------
0202 CREATE TABLE "TaxRule" (
0203     "id" TEXT NOT NULL,
0204     "hotelId" TEXT NOT NULL,
0205     "name" TEXT NOT NULL,
0206     "basis" "TaxBasis" NOT NULL DEFAULT 'PERCENT',
0207     "amount" DECIMAL(10,2) NOT NULL,
0208     "appliesTo" "TaxAppliesTo" NOT NULL DEFAULT 'ALL',
0209     "chargeBasis" "TaxChargeBasis" NOT NULL DEFAULT 'PER_STAY',
0210     "isInclusive" BOOLEAN NOT NULL DEFAULT false,
0211     "sortOrder" INTEGER NOT NULL DEFAULT 0,
0212     "isActive" BOOLEAN NOT NULL DEFAULT true,
0213     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0214     "updatedAt" TIMESTAMP(3) NOT NULL,
0215     CONSTRAINT "TaxRule_pkey" PRIMARY KEY ("id"),
0216     CONSTRAINT "TaxRule_amount_nonnegative" CHECK ("amount" >= 0)
0217 );
0218 
0219 CREATE UNIQUE INDEX "TaxRule_id_hotelId_key" ON "TaxRule"("id", "hotelId");
0220 CREATE INDEX "TaxRule_hotelId_isActive_idx" ON "TaxRule"("hotelId", "isActive");
0221 
0222 ALTER TABLE "TaxRule" ADD CONSTRAINT "TaxRule_hotelId_fkey"
0223     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0224 
0225 -- Feature switches ----------------------------------------------------------
0226 CREATE TABLE "HotelPricingSettings" (
0227     "id" TEXT NOT NULL,
0228     "hotelId" TEXT NOT NULL,
0229     "pricingModel" "PricingModel" NOT NULL DEFAULT 'LEGACY_BASE_RATE',
0230     "useOccupancyRates" BOOLEAN NOT NULL DEFAULT false,
0231     "useMealPlans" BOOLEAN NOT NULL DEFAULT false,
0232     "useSeasonalPricing" BOOLEAN NOT NULL DEFAULT false,
0233     "useWeekendPricing" BOOLEAN NOT NULL DEFAULT false,
0234     "useChildPricing" BOOLEAN NOT NULL DEFAULT false,
0235     "useExtraBeds" BOOLEAN NOT NULL DEFAULT false,
0236     "useTaxes" BOOLEAN NOT NULL DEFAULT false,
0237     "pricesIncludeTax" BOOLEAN NOT NULL DEFAULT false,
0238     "updatedAt" TIMESTAMP(3) NOT NULL,
0239     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0240     CONSTRAINT "HotelPricingSettings_pkey" PRIMARY KEY ("id")
0241 );
0242 
0243 CREATE UNIQUE INDEX "HotelPricingSettings_hotelId_key" ON "HotelPricingSettings"("hotelId");
0244 
0245 ALTER TABLE "HotelPricingSettings" ADD CONSTRAINT "HotelPricingSettings_hotelId_fkey"
0246     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0247 
0248 -- Reservation price snapshots ----------------------------------------------
0249 CREATE TABLE "ReservationPriceSnapshot" (
0250     "id" TEXT NOT NULL,
0251     "hotelId" TEXT NOT NULL,
0252     "reservationId" TEXT NOT NULL,
0253     "pricingModel" "PricingModel" NOT NULL,
0254     "currency" TEXT NOT NULL,
0255     "occupancyName" TEXT,
0256     "mealPlanName" TEXT,
0257     "mealPlanBasis" "MealPlanPricingBasis",
0258     "nightlyRate" DECIMAL(10,2) NOT NULL,
0259     "nights" INTEGER NOT NULL,
0260     "adults" INTEGER NOT NULL DEFAULT 1,
0261     "children" INTEGER NOT NULL DEFAULT 0,
0262     "extraBeds" INTEGER NOT NULL DEFAULT 0,
0263     "roomTotal" DECIMAL(10,2) NOT NULL,
0264     "mealsTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
0265     "extrasTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
0266     "adjustmentsTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
0267     "discountTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
0268     "taxTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
0269     "grandTotal" DECIMAL(10,2) NOT NULL,
0270     "breakdown" JSONB NOT NULL,
0271     "createdById" TEXT NOT NULL,
0272     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0273     CONSTRAINT "ReservationPriceSnapshot_pkey" PRIMARY KEY ("id"),
0274     CONSTRAINT "ReservationPriceSnapshot_nights_positive" CHECK ("nights" > 0),
0275     CONSTRAINT "ReservationPriceSnapshot_grandTotal_nonnegative" CHECK ("grandTotal" >= 0)
0276 );
0277 
0278 CREATE UNIQUE INDEX "ReservationPriceSnapshot_reservationId_key" ON "ReservationPriceSnapshot"("reservationId");
0279 CREATE UNIQUE INDEX "ReservationPriceSnapshot_reservationId_hotelId_key" ON "ReservationPriceSnapshot"("reservationId", "hotelId");
0280 CREATE INDEX "ReservationPriceSnapshot_hotelId_createdAt_idx" ON "ReservationPriceSnapshot"("hotelId", "createdAt");
0281 
0282 ALTER TABLE "ReservationPriceSnapshot" ADD CONSTRAINT "ReservationPriceSnapshot_hotelId_fkey"
0283     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0284 ALTER TABLE "ReservationPriceSnapshot" ADD CONSTRAINT "ReservationPriceSnapshot_reservationId_hotelId_fkey"
0285     FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
0286 
0287 CREATE TABLE "ReservationPriceChange" (
0288     "id" TEXT NOT NULL,
0289     "hotelId" TEXT NOT NULL,
0290     "reservationId" TEXT NOT NULL,
0291     "previousTotal" DECIMAL(10,2) NOT NULL,
0292     "newTotal" DECIMAL(10,2) NOT NULL,
0293     "reason" TEXT,
0294     "breakdown" JSONB NOT NULL,
0295     "changedById" TEXT NOT NULL,
0296     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0297     CONSTRAINT "ReservationPriceChange_pkey" PRIMARY KEY ("id")
0298 );
0299 
0300 CREATE INDEX "ReservationPriceChange_hotelId_reservationId_createdAt_idx" ON "ReservationPriceChange"("hotelId", "reservationId", "createdAt");
0301 
0302 ALTER TABLE "ReservationPriceChange" ADD CONSTRAINT "ReservationPriceChange_hotelId_fkey"
0303     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0304 ALTER TABLE "ReservationPriceChange" ADD CONSTRAINT "ReservationPriceChange_reservationId_hotelId_fkey"
0305     FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE;
```

### 21. `prisma/migrations/20261031160000_price_version_history/migration.sql`

```text
0001 -- Pricing version history and financial-record retention.
0002 --
0003 -- Additive and safe for existing data:
0004 --   * existing snapshots become version 1 (the original agreement),
0005 --   * existing price changes keep their totals and get null version links,
0006 --   * no row is rewritten and no column is dropped.
0007 --
0008 -- It also makes the evidence durable:
0009 --   * snapshots are append-only (a trigger rejects UPDATE),
0010 --   * pricing rows are never removed by cascading from a reservation or a hotel
0011 --     (RESTRICT instead of CASCADE), so removing a reservation or a hotel cannot
0012 --     silently erase what a guest was charged.
0013 
0014 -- 1. Versioned snapshots -----------------------------------------------------
0015 ALTER TABLE "ReservationPriceSnapshot"
0016     ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
0017 
0018 ALTER TABLE "ReservationPriceSnapshot"
0019     ADD CONSTRAINT "ReservationPriceSnapshot_version_positive" CHECK ("version" >= 1);
0020 
0021 -- The old "one snapshot per reservation" uniqueness is what made repricing
0022 -- destructive; versions replace it.
0023 DROP INDEX IF EXISTS "ReservationPriceSnapshot_reservationId_key";
0024 DROP INDEX IF EXISTS "ReservationPriceSnapshot_reservationId_hotelId_key";
0025 
0026 CREATE UNIQUE INDEX "ReservationPriceSnapshot_reservationId_version_key"
0027     ON "ReservationPriceSnapshot"("reservationId", "version");
0028 
0029 CREATE INDEX "ReservationPriceSnapshot_reservationId_version_idx"
0030     ON "ReservationPriceSnapshot"("reservationId", "version" DESC);
0031 
0032 -- 2. Link each price change to the versions it moved between ------------------
0033 ALTER TABLE "ReservationPriceChange"
0034     ADD COLUMN "previousVersion" INTEGER,
0035     ADD COLUMN "newVersion" INTEGER;
0036 
0037 -- 3. Retention: no cascading deletion of financial evidence -------------------
0038 ALTER TABLE "ReservationPriceSnapshot"
0039     DROP CONSTRAINT IF EXISTS "ReservationPriceSnapshot_reservationId_hotelId_fkey";
0040 ALTER TABLE "ReservationPriceSnapshot"
0041     ADD CONSTRAINT "ReservationPriceSnapshot_reservationId_hotelId_fkey"
0042     FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId")
0043     ON DELETE RESTRICT ON UPDATE CASCADE;
0044 
0045 ALTER TABLE "ReservationPriceSnapshot"
0046     DROP CONSTRAINT IF EXISTS "ReservationPriceSnapshot_hotelId_fkey";
0047 ALTER TABLE "ReservationPriceSnapshot"
0048     ADD CONSTRAINT "ReservationPriceSnapshot_hotelId_fkey"
0049     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id")
0050     ON DELETE RESTRICT ON UPDATE CASCADE;
0051 
0052 ALTER TABLE "ReservationPriceChange"
0053     DROP CONSTRAINT IF EXISTS "ReservationPriceChange_reservationId_hotelId_fkey";
0054 ALTER TABLE "ReservationPriceChange"
0055     ADD CONSTRAINT "ReservationPriceChange_reservationId_hotelId_fkey"
0056     FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId")
0057     ON DELETE RESTRICT ON UPDATE CASCADE;
0058 
0059 ALTER TABLE "ReservationPriceChange"
0060     DROP CONSTRAINT IF EXISTS "ReservationPriceChange_hotelId_fkey";
0061 ALTER TABLE "ReservationPriceChange"
0062     ADD CONSTRAINT "ReservationPriceChange_hotelId_fkey"
0063     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id")
0064     ON DELETE RESTRICT ON UPDATE CASCADE;
0065 
0066 -- 4. Immutability: an agreed price version is written once and never updated --
0067 CREATE OR REPLACE FUNCTION "ReservationPriceSnapshot_immutable"()
0068 RETURNS trigger AS $$
0069 BEGIN
0070     RAISE EXCEPTION
0071         'ReservationPriceSnapshot rows are immutable: append a new version instead of updating version %',
0072         OLD."version"
0073         USING ERRCODE = 'restrict_violation';
0074 END;
0075 $$ LANGUAGE plpgsql;
0076 
0077 DROP TRIGGER IF EXISTS "ReservationPriceSnapshot_immutable" ON "ReservationPriceSnapshot";
0078 CREATE TRIGGER "ReservationPriceSnapshot_immutable"
0079     BEFORE UPDATE ON "ReservationPriceSnapshot"
0080     FOR EACH ROW EXECUTE FUNCTION "ReservationPriceSnapshot_immutable"();
```

### 22. `prisma/migrations/20261101120000_add_reservation_extension_history/migration.sql`

```text
0001 -- Auditable stay extensions.
0002 --
0003 -- Why a dedicated table instead of reusing "ReservationPriceChange":
0004 --   ReservationPriceChange means "the price of the same stay was re-agreed",
0005 --   with a previousTotal/newTotal for the whole booking and a version bump of
0006 --   the frozen snapshot. An extension does not re-agree the stay: it leaves the
0007 --   original agreement (snapshot version 1..N) untouched and adds a bounded
0008 --   number of extra nights at an explicitly agreed rate. Recording that as a
0009 --   price change would give the folio, the snapshot and the change row three
0010 --   different stories, and would make the pricing history claim a reprice that
0011 --   never happened. Extensions therefore get their own append-only row.
0012 --
0013 -- Additive and safe for existing data:
0014 --   * one new table, no column is added to, rewritten in, or dropped from any
0015 --     existing table;
0016 --   * existing reservations simply have no extension rows;
0017 --   * financial evidence is protected like the pricing rows: neither the
0018 --     reservation nor the hotel can be deleted while an extension exists.
0019 
0020 CREATE TABLE "ReservationExtension" (
0021     "id" TEXT NOT NULL,
0022     "hotelId" TEXT NOT NULL,
0023     "reservationId" TEXT NOT NULL,
0024     "previousCheckOut" TIMESTAMP(3) NOT NULL,
0025     "newCheckOut" TIMESTAMP(3) NOT NULL,
0026     "additionalNights" INTEGER NOT NULL,
0027     "nightlyRate" DECIMAL(10,2) NOT NULL,
0028     "additionalCharge" DECIMAL(10,2) NOT NULL,
0029     "currency" TEXT NOT NULL,
0030     "rooms" JSONB NOT NULL,
0031     "folioId" TEXT NOT NULL,
0032     "folioItemIds" JSONB NOT NULL,
0033     "priceVersion" INTEGER,
0034     "note" TEXT,
0035     "approvedById" TEXT NOT NULL,
0036     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0037 
0038     CONSTRAINT "ReservationExtension_pkey" PRIMARY KEY ("id")
0039 );
0040 
0041 -- Shape guards: an extension must move the checkout forward by at least one
0042 -- night and must describe a non-negative charge.
0043 ALTER TABLE "ReservationExtension"
0044     ADD CONSTRAINT "ReservationExtension_nights_positive" CHECK ("additionalNights" >= 1),
0045     ADD CONSTRAINT "ReservationExtension_checkout_moves_forward" CHECK ("newCheckOut" > "previousCheckOut"),
0046     ADD CONSTRAINT "ReservationExtension_charge_non_negative" CHECK ("additionalCharge" >= 0),
0047     ADD CONSTRAINT "ReservationExtension_rate_non_negative" CHECK ("nightlyRate" >= 0);
0048 
0049 -- A repeated or concurrent request that starts from the same checkout moment
0050 -- can only be recorded once, so the same nights cannot be charged twice.
0051 CREATE UNIQUE INDEX "ReservationExtension_reservationId_previousCheckOut_key"
0052     ON "ReservationExtension"("reservationId", "previousCheckOut");
0053 
0054 CREATE INDEX "ReservationExtension_hotelId_reservationId_createdAt_idx"
0055     ON "ReservationExtension"("hotelId", "reservationId", "createdAt");
0056 
0057 CREATE INDEX "ReservationExtension_hotelId_createdAt_idx"
0058     ON "ReservationExtension"("hotelId", "createdAt");
0059 
0060 -- Tenant-scoped parents. RESTRICT (the PostgreSQL default for NO ACTION is
0061 -- weaker in intent, so it is stated explicitly): deleting a hotel or a
0062 -- reservation can never cascade away what a guest was charged for their
0063 -- extension.
0064 ALTER TABLE "ReservationExtension"
0065     ADD CONSTRAINT "ReservationExtension_hotelId_fkey"
0066     FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0067 
0068 ALTER TABLE "ReservationExtension"
0069     ADD CONSTRAINT "ReservationExtension_reservationId_hotelId_fkey"
0070     FOREIGN KEY ("reservationId", "hotelId") REFERENCES "Reservation"("id", "hotelId")
0071     ON DELETE RESTRICT ON UPDATE CASCADE;
0072 
0073 ALTER TABLE "ReservationExtension"
0074     ADD CONSTRAINT "ReservationExtension_approvedById_fkey"
0075     FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
0076 
0077 -- Child-side index for the (reservationId, hotelId) composite foreign key.
0078 CREATE INDEX "ReservationExtension_reservationId_hotelId_idx"
0079     ON "ReservationExtension"("reservationId", "hotelId");
```

### 23. `prisma/migrations/20261104120000_inventory_request_ledger/migration.sql`

```text
0001 -- Additive replay ledger. Existing stock and transaction history is untouched.
0002 CREATE TABLE "InventoryRequest" (
0003     "id" TEXT NOT NULL,
0004     "hotelId" TEXT NOT NULL,
0005     "operation" TEXT NOT NULL,
0006     "requestKey" TEXT NOT NULL,
0007     "fingerprint" TEXT NOT NULL,
0008     "response" JSONB NOT NULL,
0009     "statusCode" INTEGER NOT NULL,
0010     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
0011     CONSTRAINT "InventoryRequest_pkey" PRIMARY KEY ("id")
0012 );
0013 CREATE UNIQUE INDEX "InventoryRequest_hotelId_operation_requestKey_key" ON "InventoryRequest"("hotelId", "operation", "requestKey");
0014 ALTER TABLE "InventoryRequest" ADD CONSTRAINT "InventoryRequest_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
0015 
0016 -- Monotonic stocktake version, initialized without changing existing balances.
0017 ALTER TABLE "InventoryItem" ADD COLUMN "stockVersion" INTEGER NOT NULL DEFAULT 0;
```

### 24. `prisma/migrations/20261107120000_auth_rate_limit/migration.sql`

```text
0001 -- Shared, atomic fixed-window counters for authentication abuse prevention.
0002 CREATE TABLE "AuthRateLimitBucket" (
0003     "key" TEXT NOT NULL,
0004     "attempts" INTEGER NOT NULL DEFAULT 0,
0005     "expiresAt" TIMESTAMPTZ(3) NOT NULL,
0006     CONSTRAINT "AuthRateLimitBucket_pkey" PRIMARY KEY ("key")
0007 );
0008 
0009 CREATE INDEX "AuthRateLimitBucket_expiresAt_idx" ON "AuthRateLimitBucket"("expiresAt");
```

### 25. `prisma/migrations/20261108120000_universal_meal_pricing/migration.sql`

```text
0001 -- Additive foundation only; existing pricing remains authoritative.
0002 CREATE TYPE "MealPlanCode" AS ENUM ('ROOM_ONLY', 'BED_BREAKFAST', 'HALF_BOARD', 'FULL_BOARD', 'ALL_INCLUSIVE');
0003 
0004 ALTER TABLE "RoomType"
0005   ADD COLUMN "maxAdults" INTEGER NOT NULL DEFAULT 2,
0006   ADD COLUMN "maxChildren" INTEGER NOT NULL DEFAULT 0,
0007   ADD COLUMN "extraAdultFee" DECIMAL(10,2) NOT NULL DEFAULT 0;
0008 -- Preserve each existing type's adult capacity; legacy capacity remains unchanged.
0009 UPDATE "RoomType" SET "maxAdults" = "capacity";
0010 
0011 CREATE TABLE "HotelMealPricing" (
0012   "id" TEXT NOT NULL,
0013   "hotelId" TEXT NOT NULL,
0014   "mealPlan" "MealPlanCode" NOT NULL,
0015   "adultSurcharge" DECIMAL(10,2) NOT NULL DEFAULT 0,
0016   "childSurcharge" DECIMAL(10,2) NOT NULL DEFAULT 0,
0017   "isActive" BOOLEAN NOT NULL DEFAULT true,
0018   CONSTRAINT "HotelMealPricing_pkey" PRIMARY KEY ("id"),
0019   CONSTRAINT "HotelMealPricing_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
0020   CONSTRAINT "HotelMealPricing_nonnegative" CHECK ("adultSurcharge" >= 0 AND "childSurcharge" >= 0)
0021 );
0022 CREATE UNIQUE INDEX "HotelMealPricing_hotelId_mealPlan_key" ON "HotelMealPricing"("hotelId", "mealPlan");
```

### 26. `prisma/migrations/20261109120000_modular_pricing_opt_in/migration.sql`

```text
0001 -- Existing hotels remain on their current pricing model; existing price snapshots
0002 -- are unchanged. This flag is not exposed until modular integration is ready.
0003 ALTER TABLE "Hotel" ADD COLUMN "useModularPricing" BOOLEAN NOT NULL DEFAULT false;
```

### 27. `prisma/migrations/20261110120000_modular_pricing_snapshot/migration.sql`

```text
0001 -- Distinguish new modular price snapshots from legacy snapshots.
0002 ALTER TYPE "PricingModel" ADD VALUE 'MODULAR_PRICING';
```

### 28. `prisma/migrations/20261111120000_hotel_branding_logo_url/migration.sql`

```text
0001 -- Keep the legacy logo column and copy existing values without altering them.
0002 ALTER TABLE "Hotel" ADD COLUMN "logoUrl" TEXT;
0003 UPDATE "Hotel" SET "logoUrl" = "logo" WHERE "logo" IS NOT NULL;
```

### 29. `prisma/migrations/20261112120000_custom_rate_rules/migration.sql`

```text
0001 -- These rules are opt-in and do not change pricing for existing properties.
0002 ALTER TABLE "Hotel" ADD COLUMN "useCustomRateRules" BOOLEAN NOT NULL DEFAULT false;
0003 CREATE TABLE "MealPlanRate" (
0004   "id" TEXT NOT NULL, "hotelId" TEXT NOT NULL, "code" TEXT NOT NULL,
0005   "name" TEXT NOT NULL, "pricePerNight" DOUBLE PRECISION NOT NULL,
0006   "perGuest" BOOLEAN NOT NULL DEFAULT true, "isActive" BOOLEAN NOT NULL DEFAULT true,
0007   "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
0008   CONSTRAINT "MealPlanRate_pkey" PRIMARY KEY ("id"),
0009   CONSTRAINT "MealPlanRate_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
0010   CONSTRAINT "MealPlanRate_price_check" CHECK ("pricePerNight" >= 0 AND "pricePerNight" <= 99999999.99)
0011 );
0012 CREATE UNIQUE INDEX "MealPlanRate_hotelId_code_key" ON "MealPlanRate"("hotelId", "code");
0013 CREATE INDEX "MealPlanRate_hotelId_isActive_idx" ON "MealPlanRate"("hotelId", "isActive");
0014 CREATE TABLE "OccupancyRateRule" (
0015   "id" TEXT NOT NULL, "hotelId" TEXT NOT NULL, "occupancyType" TEXT NOT NULL, "label" TEXT NOT NULL,
0016   "includedAdults" INTEGER NOT NULL, "surchargeAmount" DOUBLE PRECISION NOT NULL, "extraAdultRate" DOUBLE PRECISION NOT NULL,
0017   "isActive" BOOLEAN NOT NULL DEFAULT true, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
0018   CONSTRAINT "OccupancyRateRule_pkey" PRIMARY KEY ("id"),
0019   CONSTRAINT "OccupancyRateRule_hotelId_fkey" FOREIGN KEY ("hotelId") REFERENCES "Hotel"("id") ON DELETE CASCADE ON UPDATE CASCADE,
0020   CONSTRAINT "OccupancyRateRule_includedAdults_check" CHECK ("includedAdults" >= 1),
0021   CONSTRAINT "OccupancyRateRule_amounts_check" CHECK ("surchargeAmount" >= 0 AND "surchargeAmount" <= 99999999.99 AND "extraAdultRate" >= 0 AND "extraAdultRate" <= 99999999.99)
0022 );
0023 CREATE UNIQUE INDEX "OccupancyRateRule_hotelId_occupancyType_key" ON "OccupancyRateRule"("hotelId", "occupancyType");
0024 CREATE INDEX "OccupancyRateRule_hotelId_isActive_idx" ON "OccupancyRateRule"("hotelId", "isActive");
0025 
0026 -- Snapshots identify this formula so unsupported repricing and extensions fail closed.
0027 ALTER TYPE "PricingModel" ADD VALUE 'CUSTOM_RATE_RULES';
```

### 30. `prisma/migrations/20261113120000_unique_manual_subscription_payment_reference/migration.sql`

```text
0001 -- Review existing manual payment logs for duplicate normalized references before
0002 -- deployment. Duplicate rows intentionally cause this migration to fail closed.
0003 -- This constraint complements, rather than replaces, the transaction-level lock.
0004 CREATE UNIQUE INDEX "AuditLog_manual_payment_reference_unique"
0005 ON "AuditLog" (UPPER(BTRIM("metadata"->>'referenceCode')))
0006 WHERE "action" = 'PLATFORM_MANUAL_PAYMENT_ACTIVATED'
0007   AND "entity" = 'Subscription'
0008   AND "metadata"->>'referenceCode' IS NOT NULL;
0009 
0010 -- AuditLog remains mutable. Strict append-only audit protection also requires a
0011 -- carefully reviewed UPDATE/DELETE-rejecting trigger and restricted database
0012 -- privileges; that separate operational policy is not installed by this index.
```

### 31. `prisma/migrations/20261114120000_repair_pricing_check_constraints/migration.sql`

```text
0001 -- Add only the pricing checks missing from older adopted databases. Fresh
0002 -- databases already have these constraints from the original migrations.
0003 -- One DO statement makes this repair atomic even if a later check fails.
0004 -- Adding a validated check scans the table and takes an ACCESS EXCLUSIVE lock;
0005 -- schedule a reviewed deployment window and ensure a verified backup first.
0006 DO $repair$
0007 DECLARE
0008   expected RECORD;
0009   existing RECORD;
0010 BEGIN
0011   LOCK TABLE public."HotelMealPricing", public."MealPlanRate", public."OccupancyRateRule" IN ACCESS EXCLUSIVE MODE;
0012 
0013   FOR expected IN
0014     SELECT * FROM (VALUES
0015       ('HotelMealPricing', 'HotelMealPricing_nonnegative',
0016        $def$CHECK ((("adultSurcharge" >= (0)::numeric) AND ("childSurcharge" >= (0)::numeric)))$def$,
0017        $expr$CHECK ("adultSurcharge" >= 0 AND "childSurcharge" >= 0)$expr$),
0018       ('MealPlanRate', 'MealPlanRate_price_check',
0019        $def$CHECK ((("pricePerNight" >= (0)::double precision) AND ("pricePerNight" <= (99999999.99)::double precision)))$def$,
0020        $expr$CHECK ("pricePerNight" >= 0 AND "pricePerNight" <= 99999999.99)$expr$),
0021       ('OccupancyRateRule', 'OccupancyRateRule_includedAdults_check',
0022        $def$CHECK (("includedAdults" >= 1))$def$,
0023        $expr$CHECK ("includedAdults" >= 1)$expr$),
0024       ('OccupancyRateRule', 'OccupancyRateRule_amounts_check',
0025        $def$CHECK ((("surchargeAmount" >= (0)::double precision) AND ("surchargeAmount" <= (99999999.99)::double precision) AND ("extraAdultRate" >= (0)::double precision) AND ("extraAdultRate" <= (99999999.99)::double precision)))$def$,
0026        $expr$CHECK ("surchargeAmount" >= 0 AND "surchargeAmount" <= 99999999.99 AND "extraAdultRate" >= 0 AND "extraAdultRate" <= 99999999.99)$expr$)
0027     ) AS specs(table_name, constraint_name, canonical_definition, create_expression)
0028   LOOP
0029     SELECT c.contype, c.convalidated, c.connoinherit, pg_get_constraintdef(c.oid) AS definition
0030       INTO existing
0031     FROM pg_constraint AS c
0032     JOIN pg_class AS t ON t.oid = c.conrelid
0033     JOIN pg_namespace AS n ON n.oid = t.relnamespace
0034     WHERE n.nspname = 'public' AND t.relname = expected.table_name AND c.conname = expected.constraint_name;
0035 
0036     IF FOUND THEN
0037       IF existing.contype <> 'c' OR NOT existing.convalidated OR existing.connoinherit
0038          OR existing.definition <> expected.canonical_definition THEN
0039         RAISE EXCEPTION 'Constraint %.% exists with a different or unvalidated definition; review schema drift before repair',
0040           expected.table_name, expected.constraint_name;
0041       END IF;
0042     ELSE
0043       EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I %s',
0044         expected.table_name, expected.constraint_name, expected.create_expression);
0045     END IF;
0046   END LOOP;
0047 END
0048 $repair$;
```

### 32. `prisma/migrations/20261115120000_append_only_audit_log/migration.sql`

```text
0001 -- Protect audit history from ordinary DML. This is defense in depth: table
0002 -- owners / privileged administrators can remove these protections. A separate
0003 -- non-owner runtime role and independently protected audit export are required.
0004 -- Block deletion or ID changes of linked hotels/users rather than cascading
0005 -- changes into audit history. Review retention and privacy requirements before
0006 -- using with real data. This statement is atomic and acquires strong locks.
0007 DO $migration$
0008 DECLARE
0009   fk RECORD;
0010   actual RECORD;
0011 BEGIN
0012   LOCK TABLE public."Hotel", public."User", public."AuditLog" IN ACCESS EXCLUSIVE MODE;
0013 
0014   FOR fk IN SELECT * FROM (VALUES
0015     ('AuditLog_hotelId_fkey', 'FOREIGN KEY ("hotelId") REFERENCES "Hotel"(id) ON UPDATE CASCADE ON DELETE CASCADE', 'hotelId', 'Hotel'),
0016     ('AuditLog_userId_fkey', 'FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL', 'userId', 'User')
0017   ) AS expected(name, definition, column_name, parent_table)
0018   LOOP
0019     SELECT c.contype, c.convalidated, pg_get_constraintdef(c.oid) AS definition INTO actual
0020     FROM pg_constraint c WHERE c.conrelid = 'public."AuditLog"'::regclass AND c.conname = fk.name;
0021     IF NOT FOUND OR actual.contype <> 'f' OR NOT actual.convalidated OR actual.definition <> fk.definition THEN
0022       RAISE EXCEPTION 'Audit foreign key % is missing or differs from the expected validated definition; review schema drift', fk.name;
0023     END IF;
0024   END LOOP;
0025 
0026   IF to_regprocedure('public.reject_audit_log_mutation()') IS NOT NULL OR EXISTS (
0027     SELECT 1 FROM pg_trigger WHERE tgrelid = 'public."AuditLog"'::regclass
0028       AND tgname IN ('AuditLog_reject_mutation', 'AuditLog_reject_truncate')
0029   ) THEN
0030     RAISE EXCEPTION 'Audit protection function or trigger already exists; review schema drift';
0031   END IF;
0032 
0033   FOR fk IN SELECT * FROM (VALUES
0034     ('AuditLog_hotelId_fkey', 'hotelId', 'Hotel'),
0035     ('AuditLog_userId_fkey', 'userId', 'User')
0036   ) AS expected(name, column_name, parent_table)
0037   LOOP
0038     EXECUTE format('ALTER TABLE public."AuditLog" DROP CONSTRAINT %I', fk.name);
0039     EXECUTE format('ALTER TABLE public."AuditLog" ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON UPDATE RESTRICT ON DELETE RESTRICT', fk.name, fk.column_name, fk.parent_table);
0040   END LOOP;
0041 
0042   EXECUTE $function$
0043     CREATE FUNCTION public.reject_audit_log_mutation() RETURNS trigger
0044     LANGUAGE plpgsql AS $body$
0045     BEGIN
0046       RAISE EXCEPTION 'AuditLog is append-only; updates, deletes and truncation are not permitted' USING ERRCODE = '55000';
0047     END
0048     $body$
0049   $function$;
0050   EXECUTE 'CREATE TRIGGER "AuditLog_reject_mutation" BEFORE UPDATE OR DELETE ON public."AuditLog" FOR EACH ROW EXECUTE FUNCTION public.reject_audit_log_mutation()';
0051   EXECUTE 'CREATE TRIGGER "AuditLog_reject_truncate" BEFORE TRUNCATE ON public."AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION public.reject_audit_log_mutation()';
0052 END
0053 $migration$;
```

### 33. `prisma/migrations/20261116120000_payment_reference_reversals/migration.sql`

```text
0001 -- Additive only: retain original amounts, statuses and references, including
0002 -- historic duplicate references. Duplicate groups remain unnormalised for review.
0003 ALTER TABLE "Payment" ADD COLUMN "normalizedReference" TEXT;
0004 ALTER TABLE "Payment" ADD COLUMN "reversalOfId" TEXT;
0005 ALTER TABLE "Payment" ADD COLUMN "reversalReason" TEXT;
0006 
0007 WITH unique_references AS (
0008   SELECT "hotelId", NULLIF(translate(translate(reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') AS normalized
0009   FROM "Payment"
0010   WHERE NULLIF(translate(translate(reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') IS NOT NULL
0011   GROUP BY "hotelId", NULLIF(translate(translate(reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '')
0012   HAVING count(*) = 1
0013 )
0014 UPDATE "Payment" p SET "normalizedReference" = u.normalized
0015 FROM unique_references u
0016 WHERE p."hotelId" = u."hotelId" AND NULLIF(translate(translate(p.reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') = u.normalized;
0017 
0018 CREATE UNIQUE INDEX "Payment_hotel_normalized_reference_unique"
0019   ON "Payment" ("hotelId", "normalizedReference") WHERE "normalizedReference" IS NOT NULL;
0020 CREATE UNIQUE INDEX "Payment_reversalOfId_key" ON "Payment" ("reversalOfId");
0021 ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reversal_original_fkey"
0022   FOREIGN KEY ("reversalOfId", "hotelId") REFERENCES "Payment" (id, "hotelId") ON DELETE RESTRICT ON UPDATE RESTRICT;
0023 
0024 -- The application lock coordinates new business writes. This trigger covers
0025 -- every database writer and refuses a new use of an unresolved legacy duplicate.
0026 -- The unique index arbitrates concurrent new references.
0027 CREATE FUNCTION "payment_reference_normalize"() RETURNS trigger LANGUAGE plpgsql AS $$
0028 BEGIN
0029   NEW."normalizedReference" := NULLIF(translate(translate(NEW.reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '');
0030   IF NEW."normalizedReference" IS NOT NULL AND EXISTS (
0031     SELECT 1 FROM "Payment" p WHERE p."hotelId" = NEW."hotelId"
0032       AND p."normalizedReference" IS NULL
0033       AND NULLIF(translate(translate(p.reference, ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), ''), 'abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'), '') = NEW."normalizedReference"
0034       AND p.id <> NEW.id
0035   ) THEN
0036     RAISE EXCEPTION 'Payment reference is already used by this hotel'
0037       USING ERRCODE = '23505', CONSTRAINT = 'Payment_hotel_normalized_reference_unique';
0038   END IF;
0039   RETURN NEW;
0040 END;
0041 $$;
0042 CREATE TRIGGER "Payment_reference_normalize" BEFORE INSERT OR UPDATE
0043   ON "Payment" FOR EACH ROW EXECUTE FUNCTION "payment_reference_normalize"();
```
