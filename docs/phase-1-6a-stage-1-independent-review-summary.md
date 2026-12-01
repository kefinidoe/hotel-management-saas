# Phase 1.6A — Stage 1 independent-review summary

This is a review brief derived from the existing inventory, not an independent certification or a new database test. Coverage describes the current feature model, not whether migrations work. The [full inventory](phase-1-6a-migration-feature-inventory.md) retains complete SQL and source SHA-256 hashes. Adoption remains **not approved**.

## 1. Ordered migration coverage

| # | Migration | Coverage |
|---:|---|---|
| 1 | `20260915161717_init` | PARTIAL |
| 2 | `20260919202946_add_guest_archive` | PARTIAL |
| 3 | `20260920051027_add_inventory_recipes_purchases_wastage` | PARTIAL |
| 4 | `20260927141709_add_inventory_item_active` | PARTIAL |
| 5 | `20260929182000_add_room_is_twin` | PARTIAL |
| 6 | `20261001120000_add_wastage_accountability` | PARTIAL |
| 7 | `20261001140000_normalize_restaurant_menu_categories` | DATA-ONLY |
| 8 | `20261001160000_add_dashboard_query_indexes` | PARTIAL |
| 9 | `20261001180000_add_room_active_status` | PARTIAL |
| 10 | `20261002090000_remove_room_is_twin` | PARTIAL |
| 11 | `20261002090100_add_half_board_meal_plan` | PARTIAL |
| 12 | `20261002090200_add_half_board_tariffs` | DATA-ONLY |
| 13 | `20261008123000_multi_tenant_saas_init` | PARTIAL |
| 14 | `20261012063000_add_payment_idempotency_key` | PARTIAL |
| 15 | `20261014020000_add_payment_request_fingerprint` | PARTIAL |
| 16 | `20261019000000_add_saas_subscription` | PARTIAL |
| 17 | `20261027100000_add_membership_department` | PARTIAL |
| 18 | `20261029120000_add_pos_charge_to_room_idempotency` | PARTIAL |
| 19 | `20261029130000_add_tenant_composite_join_fks` | PARTIAL |
| 20 | `20261031120000_add_pricing_engine` | PARTIAL |
| 21 | `20261031160000_price_version_history` | PARTIAL |
| 22 | `20261101120000_add_reservation_extension_history` | PARTIAL |
| 23 | `20261104120000_inventory_request_ledger` | PARTIAL |
| 24 | `20261107120000_auth_rate_limit` | MISSING |
| 25 | `20261108120000_universal_meal_pricing` | MISSING |
| 26 | `20261109120000_modular_pricing_opt_in` | MISSING |
| 27 | `20261110120000_modular_pricing_snapshot` | MISSING |
| 28 | `20261111120000_hotel_branding_logo_url` | MISSING |
| 29 | `20261112120000_custom_rate_rules` | MISSING |
| 30 | `20261113120000_unique_manual_subscription_payment_reference` | MISSING |
| 31 | `20261114120000_repair_pricing_check_constraints` | SCHEMA-INDISTINGUISHABLE |
| 32 | `20261115120000_append_only_audit_log` | MISSING |
| 33 | `20261116120000_payment_reference_reversals` | MISSING |

No migration is classified COMPLETE. DATA-ONLY migrations cannot be identified reliably from schema alone; SCHEMA-INDISTINGUISHABLE describes a repair whose healthy post-state may already exist.

## 2. Missing or weak probes: #24–#33

The inventory identifies **no current feature probe for any effect introduced by #24–#33**. The following are missing, not independently validated definitions. For every object, check schema and identity, and all applicable type, nullability, default, ownership and validity semantics; verify mutable data separately and never treat present data alone as proof of history.

- **#24:** AuthRateLimitBucket relation kind, key/attempts/expiresAt types and defaults, primary key, expiry index definition and validity.
- **#25:** MealPlanCode labels/order; RoomType maxAdults, maxChildren, extraAdultFee definitions and capacity backfill; every HotelMealPricing column, PK, hotel FK and actions, nonnegative check and validation, hotel/meal-plan unique index.
- **#26:** Hotel.useModularPricing type, nullability and default.
- **#27:** PricingModel MODULAR_PRICING and complete enum namespace, labels and ordering.
- **#28:** Hotel.logoUrl type/nullability and logo-copy backfill; preservation of legacy logo.
- **#29:** Hotel.useCustomRateRules definition; PricingModel CUSTOM_RATE_RULES; MealPlanRate and OccupancyRateRule relations and all column types/defaults, PKs, hotel FKs/actions, unique and ordinary indexes, three precise validated pricing checks.
- **#30:** AuditLog_manual_payment_reference_unique target, uniqueness, normalized expression, action/entity/non-null predicate, validity and readiness; duplicate-data preconditions.
- **#31:** canonical validated HotelMealPricing_nonnegative, MealPlanRate_price_check, OccupancyRateRule_includedAdults_check and OccupancyRateRule_amounts_check, including relation, expression, validation and inheritance properties. Existing earlier checks do not prove the repair ran.
- **#32:** both AuditLog foreign keys and exact targets, columns, RESTRICT actions and validation; reject_audit_log_mutation() signature, language, body/security; both mutation and truncate triggers, targets, timing, events, row/statement level, function and enabled state.
- **#33:** Payment normalizedReference, reversalOfId, reversalReason definitions; reference-backfill and legacy duplicate invariants; normalized-reference partial unique and reversal unique index definitions and validity; composite reversal FK and RESTRICT actions; normalization function and trigger body, signature, table, events, timing and enabled state.

## 3. Schema-identical history: #12 and #31

- **#12:** tariff insertion is data-only, and rows can change later. Where reliable, contiguous, checksum-verified successful ledger evidence is unavailable, classify #11/#12 as ambiguous; do not automatically baseline or issue pending commands. Require a reviewed, auditable, evidence-backed operator decision, with a design for recording it without falsifying Prisma history. Apply the same reasoning to #7.
- **#31:** independently verify all four canonical validated checks. A clean #30 schema may already contain them, so use trustworthy ledger/history evidence to distinguish #30 from #31; otherwise report ambiguity and refuse an automatic plan. A damaged pre-repair state can be different; do not infer safe history merely from restored checks.

## 4. Proposed checkpoint architecture — not implemented

1. Maintain a reviewed, versioned effect registry tied to SQL bytes, mapping each operation and lifecycle to before/after semantics, probes and tests. Independently reconcile it with every migration and manifest; explicitly review dynamic SQL, transient effects and DML.
2. Use schema-qualified, definition-aware catalog probes for relations, columns, enums, indexes, keys/checks/FKs, functions and triggers, including validation and enabled state. Compare normalized PostgreSQL semantics; preserve intended FK actions.
3. Evaluate cumulative prefix effects and exclude incompatible later effects; return explicit ambiguity for equivalent prefixes. Refuse partial, mixed, unknown or contradictory states rather than selecting the first/latest match. A separate checkpoint for every migration is not assumed.
4. Validate contiguous, checksum-verified ledger history alongside schema. Establish a restricted adoption principal, a shared advisory-lock protocol and independently verified maintenance/exclusive-DDL controls. Recheck full schema and ledger in the write transaction. Refuse when privileged or non-cooperating DDL cannot be excluded; cover empty, baseline and pending paths. These are proposed controls, not a proven concurrency solution.

## 5. Principal risks

- The inventory reports #23 `saas_current` has no forbids and that #24–#33 do not alter the current feature vector. Prior disposable PG17 probes observed healthy later prefixes and one damaged variant per later migration matching #23; ledgerless plans could mark applied work pending, while complete later ledgers were rejected. This is limited local evidence, not a claim about any remote database.
- Weak name/presence probes can accept wrong definitions; sparse, non-cumulative requirements can accept incomplete foundations or future partial states. Empty detection excludes some types of objects. Schema-equivalent migrations cannot establish history.
- A prior local two-session PG17 probe observed a column dropped after the guard while 11 baseline rows committed. A ledger lock and tracked-feature snapshot do not by themselves prevent arbitrary DDL.
- The adoption CLI stop does not disable direct planner/baseline calls, target-check or raw Prisma/SQL. The inventory does not certify any adoption path.

## 6. Required test cases / Stage 2 verification gate

The following are proposed acceptance tests to implement and pass **before enabling adoption or accepting a Stage 2 repair**; they are not reported as already passed.

- **Healthy prefixes:** on disposable real PostgreSQL 17, build empty plus each prefix #1–#33, independently compare every expected effect to catalog definitions, and assert correct unique classification or explicit ambiguity; never mark applied migrations pending. Explicitly test #11/#12/#13 and #30/#31.
- **Every probe:** positive and negative catalog tests for each effect: absent and wrong-kind relations; wrong type, precision, nullability/default; missing/reordered enum values; wrong PK/unique/index columns, expression, predicate, validity/readiness; wrong/unvalidated checks; wrong FK table, columns, actions or validation; altered function and missing/disabled/misdirected trigger. Include wrong-schema and same-name lookalikes.
- **Partial and mixed:** interrupt or emulate each multi-step/guarded migration, introduce later objects early, remove earlier prerequisites while retaining later objects, and add unexpected public objects; require unknown/ambiguous refusal, never an earlier fallback.
- **Ledger:** absent and complete contiguous histories; gaps, duplicate successes, checksum mismatch, unknown migration, unfinished, rollback-only, rollback-then-success, success-then-rollback and contradictory timestamps. Combine with schema disagreement and both schema-identical boundaries; assert no unsafe baseline or pending commands.
- **#31:** healthy no-op; individually missing each of four checks; invalid data; wrong expression and NOT VALID; atomic rollback and unchanged rows after failure; matching schema with distinct ledger histories.
- **Concurrency:** two independent sessions exercising column alteration, index creation/drop, constraint changes, trigger/function changes, new table creation and concurrent migration; test cooperative lock waits and non-cooperative DDL, with zero baseline writes on violations, across empty, legacy, SaaS and pending paths. Validate actual maintenance privileges and bypass assumptions.
- **Tooling:** manifest hashes and LF, full real-PG17 rehearsal using pinned Prisma 5.17.0 native engine, supported permissions and maintenance window; keep PGlite supplemental. Run without connecting to remote databases.

## 7. Independent verification and unresolved assumptions

- Independently audit the inventory's effect/probe mapping and handwritten migration summaries against all SQL, especially dynamic DO/EXECUTE and #24–#33; SQL appendices are source transcription, not catalog proof.
- Confirm catalog predicates and each negative case on PostgreSQL, including relation kinds, normalization across supported versions, legitimate drift and platform-managed exclusions. Feature-name mentions in tests are not proof of definition coverage.
- Reproduce the prior local classification and DDL-race observations independently; the experiments did not exhaust all damaged states or execution paths. No remote database was inspected for this inventory.
- Verify the pinned native Prisma engine and official full-chain rehearsal; earlier attempts were blocked by unavailable engine/psql tooling. Decide acceptable evidence and audit recording for ambiguous histories, and prove enforceable maintenance/role controls. Until resolved, no adoption approval is implied.
