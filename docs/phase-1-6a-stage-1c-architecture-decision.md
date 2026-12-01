# Phase 1.6A — Stage 1C architecture and risk decision

## 1. Executive verdict

**Not implementation-ready.** The architecture below is a conservative, implementable direction, not a proof of completeness or operational concurrency safety. The #24–#33 object mapping is specified below, but an independently reviewed, exhaustive object-by-object registry for #1–#23, a demonstrably enforceable DDL exclusion protocol, provenance policy, and #19 remediation decision remain blockers. A pasted source appendix or generalized probe recipe is not that registry. No runtime verification, Prisma native-engine verification, or approval to adopt is claimed. The CLI remains stopped.

**Evidence vocabulary:** **F** = fact established from current source; **R** = design recommendation; **V** = hypothesis requiring future disposable PostgreSQL/native-engine verification; **Q** = decision or evidence missing. All source line references are relative to `prisma/migrations/<migration>/migration.sql` unless stated otherwise.

## 2. Repository baseline and preservation record

**F:** Before source inspection the branch was `arena/ecad8ce8-hotel-management-saas`, HEAD `f5b1593c77ec5eb5cb53daa3fe01d610ea6602d2`. The following exact `git status --porcelain=v1 --untracked-files=all` was recorded before creating this report; pre-existing modified and untracked files are intentionally preserved. The only new working-tree file in this stage is this report. The checked-in commit does not describe all audited content: the manifest is modified and migrations #31–#33 are untracked. Source set: 33 migration directories/files, 33 working-tree manifest entries, ordered names and raw-byte SHA-256 values matched; `migration_lock.toml` specifies provider, not migration history. No database or migration/baseline command was used.

```text
 M .github/scripts/ci-vitest-summary.mjs
 M .github/workflows/ci.yml
 M __tests__/auth/membership-invitations.test.ts
 M __tests__/folios/folio-payment-isolation.test.ts
 M __tests__/platform/platform-administration.test.ts
 M __tests__/pricing/pricing-api.test.ts
 M __tests__/reservations/reservation-isolation.test.ts
 M __tests__/schema/migration-adoption.test.ts
 M __tests__/schema/migrations.test.ts
 M __tests__/scripts/cleanup-scope.test.ts
 M __tests__/scripts/migration-evidence-tools.test.ts
 M __tests__/security/auth-rate-limit.integration.test.ts
 M __tests__/security/global-origin.test.ts
 M __tests__/settings/hotel-settings.test.ts
 M __tests__/settings/settings-billing-audit.test.ts
 M __tests__/staff/multi-tenant-staff.test.ts
 M __tests__/subscriptions/manual-payment-route.test.ts
 M __tests__/subscriptions/subscription-entitlements.test.ts
 M app/api/check-in/route.ts
 M app/api/folios/[id]/route.ts
 M app/api/guests/[id]/route.ts
 M app/api/hotel/settings/route.ts
 M app/api/maintenance/[id]/route.ts
 M app/api/maintenance/route.ts
 M app/api/payments/route.ts
 M app/api/platform/hotels/[id]/status/route.ts
 M app/api/platform/hotels/[id]/subscription/route.ts
 M app/api/platform/subscriptions/route.ts
 M app/api/pricing/[entity]/route.ts
 M app/api/pricing/room-rates/route.ts
 M app/api/pricing/route.ts
 M app/api/reports/route.ts
 M app/api/reservations/[id]/check-in/route.ts
 M app/api/reservations/[id]/extend/route.ts
 M app/api/reservations/[id]/route.ts
 M app/api/restaurant/pay-now/route.ts
 M app/api/settings/meals/route.ts
 M app/api/staff/[id]/route.ts
 M app/api/staff/route.ts
 M app/api/subscription/route.ts
 M app/dashboard/front-desk/page.tsx
 M app/dashboard/page.tsx
 M components/platform/PlatformClient.tsx
 M components/subscription/SubscriptionClient.tsx
 M docs/migration-strategy.md
 M lib/activate-manual-subscription.ts
 M lib/billing.ts
 M lib/entitlements.ts
 M lib/financial-mutation-validation.ts
 M lib/pricing/admin.ts
 M lib/restaurant.ts
 M lib/stay-service.ts
 M package-lock.json
 M package.json
 M prisma/migration-release-manifest.json
 M prisma/schema.prisma
 M scripts/clean-test-data.ts
 M scripts/migrate-adopt.mjs
 M scripts/migration-ledger.mjs
 M scripts/native-engine-verify.mjs
 M scripts/restore-rehearsal.mjs
?? .github/scripts/ci-audit-protection.sql
?? __tests__/folios/folio-decimal.test.ts
?? __tests__/frontend/platform-currency.test.tsx
?? __tests__/frontend/subscription-payment-instructions.test.tsx
?? __tests__/schema/adoption-safety-stop.test.ts
?? __tests__/schema/adoption-transaction.test.ts
?? __tests__/schema/audit-append-only.test.ts
?? __tests__/schema/pricing-check-repair.test.ts
?? __tests__/schema/runtime-role-proposal.test.ts
?? __tests__/scripts/audit-rehearsal-ledger.test.ts
?? __tests__/scripts/audit-runtime-role-check.test.ts
?? __tests__/scripts/native-engine-audit-probe.test.ts
?? app/api/payments/[id]/reverse/route.ts
?? docs/audit-event-inventory.md
?? docs/audit-log-protection-design.md
?? docs/audit-protection-rollout.md
?? docs/phase-1-6a-independent-evidence-audit.md
?? docs/phase-1-6a-migration-feature-inventory.md
?? docs/phase-1-6a-stage-1-independent-review-summary.md
?? docs/pricing-constraint-repair-review.md
?? lib/payment-reference.ts
?? lib/platform-currency.ts
?? lib/platform-lifecycle.ts
?? prisma/migrations/20261114120000_repair_pricing_check_constraints/migration.sql
?? prisma/migrations/20261115120000_append_only_audit_log/migration.sql
?? prisma/migrations/20261116120000_payment_reference_reversals/migration.sql
?? proposals/runtime-role.sql
?? scripts/audit-rehearsal-ledger.mjs
?? scripts/audit-restored-prisma-rehearsal.ps1
?? scripts/audit-runtime-role-check.mjs
?? scripts/native-engine-audit-probe.mjs
?? scripts/payment-reference-duplicates.mjs
```

**F:** Inspected `docs/phase-1-6a-independent-evidence-audit.md`, migration inventory, `docs/migration-strategy.md`, all 33 migration files (99,145 bytes), `scripts/migration-ledger.mjs`, `scripts/migrate-adopt.mjs`, relevant adoption/baseline test sources, PGlite migration runner, `migrations.test.ts`, pricing and audit tests, `target-check.mjs` and evidence-tool test descriptions. No tests were run: existing PGlite migration tests execute migrations and are outside this stage's permission. `adoption-transaction.test.ts` exercises pre-write tracked-feature/ledger differences in PGlite; it is not a two-session arbitrary-DDL proof. `migration-adoption.test.ts` uses synthetic Boolean vectors and still expects #12 pending. `migration-strategy.md` has a stop banner above historical claims and commands; the old passages are not current safety evidence. `target-check.mjs` invokes the shared planner independently; the CLI stop is not a universal write prohibition.

## 3. Facts and immediate decisions

### #13 — AuditLog ownership

**F:** `20261008123000_multi_tenant_saas_init` 97,117 adds and backfills `AuditLog.hotelId`, while 119–136 sets NOT NULL on other tables but not AuditLog; 364–365 adds its hotel FK. `scripts/migration-ledger.mjs`'s `column_AuditLog_hotelId` checks presence only, not NOT NULL. `saas_through_081` uses that presence test; no reviewed checkpoint was found explicitly asserting non-null. The inventory matrix's “enforces hotelId across tenant tables” is imprecise and can be read as universal NOT NULL; the exact appendix is correct. **R:** correct documentation and verify nullable TEXT, namespace, column default, and exact FK per prefix (#32 later changes FK actions), alongside all other cumulative effects. **R:** no forward migration is warranted solely to match the historical schema; never make the audit column non-null as an adoption workaround. **Q:** a separate product/security requirement for universal tenant attribution would require independent authorization and data review, not inference here.

### #19 — existing mismatched tenant IDs

**F:** `20261029130000_add_tenant_composite_join_fks` 29–126 checks cross-tenant referenced parents/orphans, not a pre-existing child `hotelId` against its authoritative parent. Its guarded columns at 132,162,185,211 may already exist. Updates at 136–140, 164–168, 187–191, 213–217 set each differing value, including a non-null mismatch, from respectively Reservation, MenuItem, Recipe, Order. Thus a partially migrated row's existing tenant ID can be silently replaced when parent prechecks pass; line 135's contrary comment is not reliable. A fresh #18 prefix without those columns is a different case. Composite FKs later constrain the new relationships but do not reconstruct previous tenant identity or undo data movement. Cross-tenant visibility/attribution and audit integrity may be affected; actual impact depends on data and transaction/execution context, which were not inspected.

**R:** do not execute or recommend pending #19 on a partial/unknown schema. An authorized later runbook must require quiescence and inspect all four child/parent mismatches and orphans, preserve evidence, and refuse non-null mismatches pending owner-directed remediation. **Q:** whether any target has already undergone an unsafe rewrite, and whether an additive post-#33 integrity/audit migration or alternative remediation is needed, cannot be determined from source. A forward migration after #19 cannot prevent #19 from rewriting data before it runs, nor recover lost values; do not assert it fixes the historical risk. Owner-approved pre-execution controls or a separately designed safe deployment path are required. **V:** future disposable tests for each child: NULL→parent, matching unchanged, deliberately mismatched non-null with valid parent links (demonstrate actual historical behavior, never weaken expectation), cross-tenant/orphan abort, unavailable parent, guarded wrong-definition column/index, interrupted rerun, concurrent parent/child writes, FK actions, rollback and preserved evidence. Tests of a proposed mitigation must assert mismatch refusal and no changes; historical SQL tests must assert observed behavior rather than pretending it refuses.

### #7, #12, #31 — history and provenance

**F:** #7 lines 4–79 is INSERT/UPDATE/DELETE only; #12 7–12 inserts tariffs with `ON CONFLICT(id) DO NOTHING`; neither changes schema. Data can be edited or already present. #31 6–48 checks/creates four pricing checks already created by #25 18–20 and #29 8–10,18–21: healthy #30/#31 can be catalog-identical if canonical definitions match. **V:** confirm exact `pg_get_constraintdef` output and #31 behavior on every supported PostgreSQL version. **R:** ledger execution evidence requires authenticated, preserved source-of-origin records: validated contiguous Prisma successes with raw checksums and trusted provenance, or separately reviewed contemporaneous immutable deployment evidence explicitly tied to target, SQL digest and outcome. A ledger row created by an earlier baseline is only an assertion, not proof of data DML. Missing, conflicting, unverifiable, or insufficient provenance => ambiguous, no baseline or pending instructions, no manual override that fabricates Prisma history. An owner attestation alone is not technical proof. **Q:** who may certify alternative evidence, how records are retained, and which evidence is acceptable must be decided before an executable adoption path; absent that decision only an independently trusted ledger is accepted.

### Guarded creation and implementation

**F:** #18 18–27,35–60 uses IF NOT EXISTS/name-scoped CHECK guard; #19 has guarded columns and indexes and `DROP CONSTRAINT IF EXISTS`; #21 23–24,38–64,67–80 guards drops and replaces function; #31 validates actual check type, validation, no-inherit and exact rendered definition; #32 14–30 checks prior FKs and refuses pre-existing function/triggers. Guard success does not establish execution history. `SCHEMA_FEATURES` verifies relation names by `to_regclass`, columns via `information_schema.columns`, indexes by name, most FKs by name, some FKs only name/delete action, one trigger only name, and one enum label; it verifies none of function body, full column/index/FK/check/trigger/enum semantics. No feature introduced by #24–#33 is in the current model. **R:** compare normalized semantic definitions and relation kind/target; wrong definitions fail closed even if names match. #31/#32 exact string guards remain migration behavior, not a replacement for a semantic registry; test search_path and version differences.

## 4. Stage 1B finding-by-finding disposition

A = new forward correction necessary; B = adoption probe/planner; C = documentation/inventory; D = history ambiguity, fail closed; E = unresolved evidence/decision. Each row gives a **primary** disposition, with other work noted. A is not assigned where necessity or scope is unproven. For exact evidence and further detail, see the named migration and lines in the Stage 1B report. A confirmed Stage 1B observation is not a COMPLETE coverage verdict.

| # / migration | 1B finding | Disposition | Decision |
|---|---|---|---|
| 1. `20260915161717_init` | INCOMPLETE | **B** | Full object registry and semantic probes missing (lines 1–386). |
| 2. `20260919202946_add_guest_archive` | CONFIRMED | **B** | Column type/null/default required (lines 1–2). |
| 3. `20260920051027_add_inventory_recipes_purchases_wastage` | INCOMPLETE | **B** | All objects and modified decimal types need definitions (lines 1–109). |
| 4. `20260927141709_add_inventory_item_active` | CONFIRMED | **B** | Verify exact definition (lines 1–2). |
| 5. `20260929182000_add_room_is_twin` | CONFIRMED | **D** | Dropped by #10; previous existence cannot prove history (lines 1–2). |
| 6. `20261001120000_add_wastage_accountability` | CONFIRMED | **B** | Verify both columns, FK and index (lines 4–13). |
| 7. `20261001140000_normalize_restaurant_menu_categories` | AMBIGUOUS | **D** | Schema-identical DML; provenance required (lines 4–79). |
| 8. `20261001160000_add_dashboard_query_indexes` | CONFIRMED | **B** | Index semantics and later removals (lines 3–19). |
| 9. `20261001180000_add_room_active_status` | CONFIRMED | **B** | Verify exact definition (lines 3–4). |
| 10. `20261002090000_remove_room_is_twin` | CONFIRMED | **D** | Transient removal destroys earlier evidence (lines 4). |
| 11. `20261002090100_add_half_board_meal_plan` | CONFIRMED | **B** | Full ordered enum, not label alone (lines 4). |
| 12. `20261002090200_add_half_board_tariffs` | AMBIGUOUS | **D** | Schema-identical DML; provenance required (lines 7–12). |
| 13. `20261008123000_multi_tenant_saas_init` | INCORRECT | **C** | Clarify nullable AuditLog; also B semantic FK/column probes (lines 77–159, 161–178). |
| 14. `20261012063000_add_payment_idempotency_key` | CONFIRMED | **B** | Verify nullable column and unique index (lines 2–5). |
| 15. `20261014020000_add_payment_request_fingerprint` | CONFIRMED | **B** | Verify nullable column (lines 2). |
| 16. `20261019000000_add_saas_subscription` | INCOMPLETE | **B** | All enum/table/index/FK definitions (lines 2–47). |
| 17. `20261027100000_add_membership_department` | CONFIRMED | **B** | Verify column; data backfill requires separate evidence (lines 3–17). |
| 18. `20261029120000_add_pos_charge_to_room_idempotency` | INCOMPLETE | **B** | Guarded lookalikes need full definition verification (lines 18–60). |
| 19. `20261029130000_add_tenant_composite_join_fks` | INCOMPLETE | **E** | Pre-existing non-null mismatch may be overwritten; mitigation/corrective migration decision outstanding (lines 29–230). |
| 20. `20261031120000_add_pricing_engine` | INCOMPLETE | **B** | All pricing object definitions need registry (lines 13–305). |
| 21. `20261031160000_price_version_history` | INCOMPLETE | **B** | Replaced indexes/FKs and trigger/function definitions (lines 15–80). |
| 22. `20261101120000_add_reservation_extension_history` | INCOMPLETE | **E** | Append-only comment is not DB enforcement; product policy/correction unresolved (lines 20–79). |
| 23. `20261104120000_inventory_request_ledger` | INCOMPLETE | **B** | All ledger table/column/index/FK definitions (lines 2–17). |
| 24. `20261107120000_auth_rate_limit` | CONFIRMED | **B** | All new definitions absent from current probes (lines 2–9). |
| 25. `20261108120000_universal_meal_pricing` | INCOMPLETE | **B** | All new definitions and data backfill evidence (lines 2–22). |
| 26. `20261109120000_modular_pricing_opt_in` | CONFIRMED | **B** | Exact flag definition (lines 3). |
| 27. `20261110120000_modular_pricing_snapshot` | CONFIRMED | **B** | Exact ordered PricingModel labels (lines 2). |
| 28. `20261111120000_hotel_branding_logo_url` | UNVERIFIABLE | **D** | Column plus mutable logo backfill; execution history requires provenance (lines 2–3). |
| 29. `20261112120000_custom_rate_rules` | INCOMPLETE | **B** | Exact flag, tables, checks, indexes, FK and enum (lines 2–27). |
| 30. `20261113120000_unique_manual_subscription_payment_reference` | CONFIRMED | **B** | Exact unique partial expression and predicate (lines 4–8). |
| 31. `20261114120000_repair_pricing_check_constraints` | AMBIGUOUS | **D** | Verify four checks; history is ambiguous even when healthy (lines 6–48). |
| 32. `20261115120000_append_only_audit_log` | INCOMPLETE | **B** | Exact two FK changes, function and two triggers (lines 7–53). |
| 33. `20261116120000_payment_reference_reversals` | INCOMPLETE | **B** | Columns, indexes, FK, normalizer/trigger and data backfill (lines 3–43). |

Additional Stage 1B cross-cutting dispositions: **B** for name-only probes, missing dynamic-SQL mapping, forbidden-object gaps and `target-check`; **C** for #30/#33 normalization and #19 comment corrections; **E** for #31/#32 definition-rendering compatibility, #22 enforcement policy, and privilege/maintenance feasibility; **D** for baseline-produced ledger provenance. #22 (`20261101120000_add_reservation_extension_history` 20–79) contains no append-only trigger, although comments describe it that way: decide whether application-level append-only is sufficient before proposing a forward migration. #30 uses `UPPER(BTRIM(...))`; #33 uses ASCII translate and removes six ASCII whitespace characters: these are not interchangeable.

## 5. Effect-to-probe coverage matrix and registry specification

**R:** Registry key = `{migrationName, sha256, source statement/line, conditional branch, object namespace/kind/identity, operation, expected-before, expected-after, probe(s), data/history evidence, later supersession, independent reviewer}`. An SQL operation can generate multiple atomic records (each column, constraint, index, enum label, function and trigger). Prefix expectation is folded from all records, not feature count. Enumerate all affected objects, including dropped/renamed ones and their required absence, plus unsupported extra objects. #5/#10 and #8/#13 are lifecycle examples. Partial/dynamic SQL must be manually expanded and reviewed. Registry entries and results must be separate from source hashes and from execution history. **Q:** the full independent registry does not yet exist; the matrix is a scoping matrix and cannot be used as executable or complete evidence.

**Probe families (exact future semantics; not implemented):** `R` = `pg_namespace`/`pg_class` relation schema, name, kind, persistence/partitioning; `C` = `pg_attribute` + `pg_type`/`pg_attrdef`, identity, type OID/typmod, collation, nullability, default, generated/identity and absence; `E` = `pg_type`/`pg_enum` namespace and all labels in order; `K` = `pg_constraint` scoped to relation/schema, type, columns, canonical expression, validation, inheritance/deferrability; `F` = K plus referenced table/columns/order, match and update/delete actions; `I` = `pg_index`/`pg_class`/`pg_am` and normalized definitions: table/schema, keys, uniqueness, expression, partial predicate, ordering/collation/opclasses, ready/valid/live and null behavior; `U` = `pg_proc`/language/namespace signature, body, volatility, strictness, security, config and ownership; `T` = `pg_trigger` table, timing/events, level, WHEN, function identity, enabled mode and args; `D` = no catalog proof of DML, only independently authenticated history plus separately tested data invariants; `X` = evaluate removal/absence/later replacement, or required precondition and failure behavior. Catalog views and semantic normalization are **V**, not already working probes. Verify the whole object definition, not just a name; conditional guards and SQL execution cannot be proven by an output object alone. Attribute a schema only after verifying search_path/namespace assumptions and allowed non-application objects.

| # / migration | Source scope / future probe family | Current adoption coverage |
|---|---|---|
| 1. `20260915161717_init` | E,R,C,K,I,F for all 20 tables, 11 enums, keys/FKs; source lines 1–386 | partial/name-based |
| 2. `20260919202946_add_guest_archive` | C: Guest.isArchived; source lines 1–2 | partial/name-based |
| 3. `20260920051027_add_inventory_recipes_purchases_wastage` | E,R,C,K,I,F: 2 enums, 5 tables, InventoryItem alterations; source lines 1–109 | partial/name-based |
| 4. `20260927141709_add_inventory_item_active` | C: InventoryItem.isActive; source lines 1–2 | partial/name-based |
| 5. `20260929182000_add_room_is_twin` | C/X: Room.isTwin, later removed; source lines 1–2 | partial/name-based |
| 6. `20261001120000_add_wastage_accountability` | C,I,F: Wastage accountability; source lines 1–13 | partial/name-based |
| 7. `20261001140000_normalize_restaurant_menu_categories` | D: category merges/deletes; source lines 1–79 | data-only; no schema probe |
| 8. `20261001160000_add_dashboard_query_indexes` | I/X: six indexes, five later removed; source lines 1–19 | partial/name-based |
| 9. `20261001180000_add_room_active_status` | C: Room.isActive; source lines 1–4 | partial/name-based |
| 10. `20261002090000_remove_room_is_twin` | X: Room.isTwin removal; source lines 1–4 | partial/name-based |
| 11. `20261002090100_add_half_board_meal_plan` | E: MealPlan label/order; source lines 1–4 | partial/name-based |
| 12. `20261002090200_add_half_board_tariffs` | D: three tariff inserts; source lines 1–12 | data-only; no schema probe |
| 13. `20261008123000_multi_tenant_saas_init` | E,R,C,K,I,F,X,D: tenancy conversion, audit/notification alterations and deletions; source lines 1–365 | partial/name-based |
| 14. `20261012063000_add_payment_idempotency_key` | C,I: Payment idempotency; source lines 1–5 | partial/name-based |
| 15. `20261014020000_add_payment_request_fingerprint` | C: Payment fingerprint; source lines 1–2 | partial/name-based |
| 16. `20261019000000_add_saas_subscription` | E,R,C,K,I,F: subscriptions; source lines 1–47 | partial/name-based |
| 17. `20261027100000_add_membership_department` | C,D: membership department/backfill; source lines 1–17 | partial/name-based |
| 18. `20261029120000_add_pos_charge_to_room_idempotency` | C,I,K,X: guarded order columns/index/check; source lines 1–60 | partial/name-based |
| 19. `20261029130000_add_tenant_composite_join_fks` | C,I,F,D,X: four tenant join tables, guarded columns/indexes, preflight/backfills and FK replacements; source lines 1–230 | partial/name-based |
| 20. `20261031120000_add_pricing_engine` | E,R,C,K,I,F: pricing enums/tables/checks/indexes/FKs; source lines 1–305 | partial/name-based |
| 21. `20261031160000_price_version_history` | C,K,I,F,U,T,X: price version, index/FK replacement, trigger/function; source lines 1–80 | partial/name-based |
| 22. `20261101120000_add_reservation_extension_history` | R,C,K,I,F: extension table and keys/checks; source lines 1–79 | partial/name-based |
| 23. `20261104120000_inventory_request_ledger` | R,C,K,I,F: inventory request and stockVersion; source lines 1–17 | partial/name-based |
| 24. `20261107120000_auth_rate_limit` | R,C,K,I: auth bucket; source lines 1–9 | none |
| 25. `20261108120000_universal_meal_pricing` | E,C,R,K,F,I,D: meal pricing; source lines 1–22 | none |
| 26. `20261109120000_modular_pricing_opt_in` | C: modular flag; source lines 1–3 | none |
| 27. `20261110120000_modular_pricing_snapshot` | E: modular enum value; source lines 1–2 | none |
| 28. `20261111120000_hotel_branding_logo_url` | C,D: logoUrl/backfill; source lines 1–3 | none |
| 29. `20261112120000_custom_rate_rules` | C,R,K,F,I,E: custom rates; source lines 1–27 | none |
| 30. `20261113120000_unique_manual_subscription_payment_reference` | I: manual payment partial expression index; source lines 1–12 | none |
| 31. `20261114120000_repair_pricing_check_constraints` | K,X,D: 4 check validations/repair and history; source lines 1–48 | none; schema-equivalent on healthy chain |
| 32. `20261115120000_append_only_audit_log` | F,U,T,X: audit guards/FK replacement/function/triggers; source lines 1–53 | none |
| 33. `20261116120000_payment_reference_reversals` | C,I,F,U,T,D: payment reversal/reference; source lines 1–43 | none |

### Exact #24–#33 target mapping

Each bullet maps the actual statement to the probe family above. All effects are required cumulatively unless later explicitly superseded. `D` is deliberately not a catalog test. Any additional defaults or PostgreSQL rendering details are to be resolved against actual SQL and tested; no object is accepted by name alone.

- **#24 `20261107120000_auth_rate_limit` 2–9:** R AuthRateLimitBucket; C key TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, expiresAt TIMESTAMPTZ(3) NOT NULL; K primary key(key); I nonunique expiresAt index. Check expected absence before #24.
- **#25 `20261108120000_universal_meal_pricing` 2–22:** E MealPlanCode = ROOM_ONLY, BED_BREAKFAST, HALF_BOARD, FULL_BOARD, ALL_INCLUSIVE in order. C RoomType maxAdults integer NOT NULL default 2, maxChildren integer NOT NULL default 0, extraAdultFee numeric(10,2) NOT NULL default 0. D `maxAdults=capacity` at migration time, not permanent equality. R HotelMealPricing; C id/hotelId text NOT NULL, mealPlan MealPlanCode NOT NULL, adultSurcharge/childSurcharge decimal(10,2) NOT NULL default 0, isActive boolean NOT NULL default true; K PK(id), validated nonnegative both surcharges; F hotelId→Hotel(id) CASCADE delete/update; I unique(hotelId,mealPlan). #31 checks same constraint.
- **#26 `20261109120000_modular_pricing_opt_in` 3:** C Hotel.useModularPricing BOOLEAN NOT NULL DEFAULT false.
- **#27 `20261110120000_modular_pricing_snapshot` 2:** E PricingModel ordered `ROOM_TYPE_OCCUPANCY, LEGACY_BASE_RATE, MODULAR_PRICING`, after #20 and before #29; after #29 append CUSTOM_RATE_RULES. SQL adds label, not a column or snapshot backfill. E/X detects label before #27.
- **#28 `20261111120000_hotel_branding_logo_url` 2–3:** C Hotel.logoUrl nullable TEXT with no specified default; D copies non-null Hotel.logo at execution, keeps legacy column; do not require continued equality.
- **#29 `20261112120000_custom_rate_rules` 2–27:** C Hotel.useCustomRateRules BOOLEAN NOT NULL DEFAULT false; R/C MealPlanRate: id,hotelId,code,name TEXT NOT NULL, pricePerNight DOUBLE PRECISION NOT NULL, perGuest/isActive BOOLEAN NOT NULL DEFAULT true, createdAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt TIMESTAMP(3) NOT NULL with no specified default. K PK(id), pricePerNight >=0 and <=99999999.99; F hotelId→Hotel(id) CASCADE/CASCADE; I unique(hotelId,code) and nonunique(hotelId,isActive). R/C OccupancyRateRule: id,hotelId,occupancyType,label TEXT NOT NULL, includedAdults INTEGER NOT NULL, surchargeAmount/extraAdultRate DOUBLE PRECISION NOT NULL, isActive BOOLEAN NOT NULL DEFAULT true, createdAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt TIMESTAMP(3) NOT NULL no specified default. K PK(id), includedAdults>=1, both amounts between 0 and 99999999.99 inclusive; F hotelId→Hotel(id) CASCADE/CASCADE; I unique(hotelId,occupancyType), nonunique(hotelId,isActive); E PricingModel appends CUSTOM_RATE_RULES. Check validation, exact definitions and expected absence before introduction.
- **#30 `20261113120000_unique_manual_subscription_payment_reference` 4–8:** I unique AuditLog index `AuditLog_manual_payment_reference_unique` on `UPPER(BTRIM(metadata->>'referenceCode'))`, predicate `action='PLATFORM_MANUAL_PAYMENT_ACTIVATED' AND entity='Subscription' AND metadata->>'referenceCode' IS NOT NULL`; compare relation, expression/predicate, uniqueness and ready/valid/live. D existing duplicates can prevent index creation: data precondition, not historical proof.
- **#31 `20261114120000_repair_pricing_check_constraints` 6–48:** K/X verify each of HotelMealPricing_nonnegative, MealPlanRate_price_check, OccupancyRateRule_includedAdults_check, OccupancyRateRule_amounts_check on correct relations, exact expression, type, validated and not no-inherit; missing check dynamically added, existing wrong/unvalidated rejected; LOCK is an execution-time condition, not durable schema. D trusted execution history required; #30/#31 schema may match. **V:** exact `pg_get_constraintdef` strings, locks and atomic behavior.
- **#32 `20261115120000_append_only_audit_log` 7–53:** X validates existing AuditLog_hotelId_fkey / userId_fkey and refuses existing protected function/triggers; F replaces AuditLog(hotelId)→Hotel(id) and AuditLog(userId)→User(id) with RESTRICT DELETE and UPDATE; validation, exact identity, columns, match/deferral. U public.reject_audit_log_mutation() returns trigger, PL/pgSQL, body raises 55000, security/config attributes. T `AuditLog_reject_mutation` BEFORE UPDATE OR DELETE FOR EACH ROW, `AuditLog_reject_truncate` BEFORE TRUNCATE FOR EACH STATEMENT, both on public AuditLog calling that function and enabled in required modes. X no future triggers/functions before #32; lock/guard effects not durable evidence. Audit protection does not prevent privileged disabling.
- **#33 `20261116120000_payment_reference_reversals` 3–43:** C Payment normalizedReference, reversalOfId, reversalReason nullable TEXT no specified defaults; D backfill normalizes only unique nonempty per-hotel references, leaving duplicate groups null and preserving original references/amounts. I unique(hotelId,normalizedReference) WHERE normalizedReference IS NOT NULL, plus unique(reversalOfId). F (reversalOfId,hotelId)→Payment(id,hotelId) RESTRICT DELETE/UPDATE. U payment_reference_normalize() RETURNS trigger PL/pgSQL, source body strips ASCII space and chars 9–13, translates a–z to A–Z, nullifies empty; checks unresolved same-hotel duplicates and raises 23505, returns NEW. T BEFORE INSERT OR UPDATE row-level on Payment to that exact function and enabled mode; inspect unqualified name/search_path and function security configuration. X absent before #33. Runtime privileges and bypass cases need testing.

## 6. Checkpoint and planner architecture

**R:** Build exact full prefix state for 0–33 by folding reviewed effects including changed and removed objects. Scan the complete application object namespace, not only a positive list; approved platform-owned objects must be enumerated and versioned, everything unknown => unsupported/contradictory. Catalog observations return PASS/FAIL/UNKNOWN (including permission errors), not Boolean success on a subset. Compare complete object identities, definitions and expected absences; forbid future/legacy-only effects by comparing the entire universe, not by an empty/sparse forbid list. Return all compatible prefixes; no latest/first fallback. Independently combine with provenance-checked ledger and data evidence.

State model: **fully verified** only when every required object and absence is verified and exactly one history is established by reliable evidence; **partially verified** for missing visibility/unimplemented probes, no plan; **unsupported** for unknown object types/versions or unsupported platform objects, no plan; **ambiguous history** for multiple compatible prefixes or unverifiable execution, no plan; **damaged/contradictory** for missing/wrong required definitions, unexpected later effects, inconsistent or inconsistent ledger, no plan. Diagnostic output may list candidate prefixes but must not issue executable baseline/pending commands outside fully verified states. Empty means all relevant application namespaces and object kinds are demonstrably empty except an explicitly verified allowlist and appropriate ledger state; absence of recognized relations is not enough. New/unknown schema objects must be detected by the same completeness boundary. Maintain target-check and all exported planners under the same fail-closed contract; do not leave indirect bypasses.

**R:** No guessed historical data-only migration is baselined. Strict no-evidence case refuses, including #7/#12 despite apparently later schema. For genuinely empty schema and empty ledger, baseline list is empty; pending instructions require the same lock/maintenance and plan rules, not an unconditional execute bypass. If no evidence establishes that a pending data-only migration has not previously run, refuse rather than replay. The separately authorized operational deployment path must own each subsequent state transition and revalidate immediately before any pending migration; do not imply a baseline transaction protects a later independent Prisma session.

## 7. Concurrency and baseline safety

**F:** `buildBaselineScript` takes an advisory transaction lock, locks the ledger and compares all ledger rows and the tracked feature vector, but it does not lock arbitrary schema DDL; `main` stops before connecting (`adoptionProtocolVerified = false`). A previous Stage 1B record describes a local DDL race; it was not repeated here.

**R minimum maintenance protocol:** use a direct single backend connection; establish a database-wide operational maintenance window externally; stop/drain application traffic and all deploy/migration processes; revoke/suspend schema CREATE and object-owner/role membership capabilities from every non-adoption ordinary role, disable job schedulers, terminate existing untrusted sessions and reject new ones for the duration. Inventory all schema owners, role inheritance, SECURITY DEFINER pathways, extension/automation roles and administrative access. Prohibit superuser, database owner and other privileged non-cooperating DDL by accountable administrative control for the entire interval. If exclusion cannot be verified, refuse: ordinary SQL cannot make a superuser unable to bypass it. Advisory locks coordinate only participants, never non-cooperating DDL. A distinct least-privilege principal reads complete catalogs and writes only the ledger, assuming its privileges and ability to acquire necessary locks are demonstrated; role/privilege arrangements themselves require verification.

In one transaction: acquire shared migration/adoption protocol lock; lock existing ledger (if present) and relevant existing relations in deterministic order; read a fresh complete schema and ledger under the agreed maintenance controls; verify target identity, raw manifest, provenance, full classification and unchanged plan; insert all or none and commit. Relation locks block many table changes but do not block creation of new objects, all schema/type/function changes, or privileged bypass. There is no general SQL `LOCK SCHEMA` assumed here. A transaction or MVCC snapshot alone does not exclude DDL; repeatable-read visibility can hide intervening changes. A final reread alone leaves a race after reread. Post-commit release of maintenance occurs only after verification of result and operational sign-off. Empty/no-ledger creation must be under the same exclusion, never an unlocked special case. Pending deploy requires the same externally enforced exclusion held across subsequent session(s), or refuse; do not claim Prisma's internal advisory lock cooperates without proof. Test rollback, timeouts, lock failure, crash, duplicate concurrent adoption, changed ledger, schema after planning, app and DDL activity; verify zero new baseline rows upon failure.

**Q/V:** Exact platform-supported privilege enforcement, roles/ownership, blocking of already-running sessions, coverage of extensions and privileged sessions, transaction isolation, Prisma's lock interactions and atomic failure behavior remain unverified. Stronger safer alternative: keep CLI disabled and produce no execution commands until a verifiable exclusive maintenance protocol exists; where it cannot exist, do not perform automated adoption. Do not suggest raw Prisma commands as an equivalent unguarded workaround.

## 8. Ledger interpretation

**R:** Validate schema, name/order and manifest version/bytes before interpreting rows; detect missing migration.sql directories rather than silently filtering them, duplicate manifest names or reordered entries. Treat ledger as untrusted until provenance is established; checksum match proves only byte agreement, not actual execution.

- Success: `finished_at IS NOT NULL AND rolled_back_at IS NULL`, valid started/finished chronology, known exact checksum, exactly one successful row per migration. Validate all ledger fields/IDs and approved Prisma semantics, not a name alone.
- Rolled back: `finished_at IS NULL AND rolled_back_at IS NOT NULL`, valid chronology; never a success. A rollback does not prove SQL effects were undone: full schema/data review remains mandatory.
- Unfinished/failed: both finish and rollback null => stop. Both set => contradiction => stop. Invalid or unordered timestamps/attempts => stop. Handle `applied_steps_count` according to demonstrated pinned Prisma semantics; it alone is not success proof.
- Retried migration: one or more fully resolved rolled-back attempts followed chronologically by one success can be accepted only when checksums, ordering, provenance, complete schema and data evidence agree; duplicates of success, rollback after success, concurrent or unorderable attempts => stop. A rollback-only latest attempt is unresolved and stops.
- Unknown name, missing file, checksum mismatch in any relevant row, duplicate IDs/successes, non-contiguous successful prefix or schema disagreement => stop, never insert history around gaps. A missing or partial ledger does not authorize silently filling missing rows. A previously baselined row needs separately recorded provenance; whether that suffices for DML history is a policy decision, otherwise ambiguity.
- **V:** verify retry/timestamp interpretation and ledger row shape with pinned Prisma 5.17.0 engine, including `resolve` conventions, without assuming `applied_steps_count` equivalence. Never modify historical rows to reconcile a mismatch automatically.

## 9. Forward corrective migrations

**R:** None can presently be declared required solely for #13; adoption must match nullable historical state. **E:** #19 may require a new forward integrity/audit repair if evidence of damage or durable guard need is established, but a migration after #19 cannot prevent its earlier update and cannot recover prior tenant IDs. Require a safe pre-#19 gate and owner-approved data remediation before deployment. **E:** #22's comment is not a DB-enforced append-only guarantee; obtain product/security decision and migration design approval before deciding whether to add protection. No migration SQL is authored or changed in this stage.

## 10. Work packages, dependency order (not authorized to implement here)

1. Resolve blockers below: owner evidence/provenance standard and #19/#22 decisions, supported platform and enforceable maintenance boundary. Independently complete/review per-object registry and SQL line/branch mapping across all 33 before implementation; establish supported catalog expected values.
2. With separate authorization, implement registry, complete probes, prefix/equivalence classifier and fail-closed evidence/ledger reconciliation; include all consumers (`target-check`, exported planners and baseline builder), preserving the CLI stop.
3. Implement verified exclusive-maintenance and transactional baseline protocol including empty/pending paths; refuse where proof is absent. Define independently audited provenance records and authorized operator decisions; never fabricate history.
4. Build disposable real-PG and pinned-Prisma engine tests, integrate manifest and guarded-object checks, update outdated tests/docs without weakening assertions. Independently review #19 mitigation and any separately approved forward migrations.
5. Only after all acceptance criteria pass and an explicit independent safety review, consider a separate decision to enable CLI. This report does not authorize doing so.

## 11. Exact acceptance test plan (future, isolated only)

- Construct each healthy prefix 0–33 from reviewed bytes on disposable PostgreSQL, with real catalog snapshots as independent oracle. Assert complete normalized definitions/absences, exact compatible prefix sets, #6/#7, #11/#12, #30/#31 equivalence and no already-executed migration reported pending. Check #13 nullable AuditLog and #21/#32 evolving FK actions.
- Per registry item generate positive and independently mutate each relevant property: schema/relation kind, type/typmod/default/nullability, enum label/order, PK/FK/check relation/columns/actions/validity, index uniqueness/column order/predicate/expression/readiness/validity, function signature/body/security and trigger target/events/level/enabled. A same-named wrong object must fail. Test #30 exact expression/predicate and #33 separate normalization/legacy duplicates, reversal FK and trigger.
- Simulate each multi-statement partial/guarded branch and later effects early, prerequisite removal, unexpected application-owned objects, wrong namespace and restricted catalog permissions. All non-complete states refuse. Check empty schema with only an enum, function, sequence, view, foreign table or unapproved schema object.
- Test #19 four child tables with NULL, matching, mismatched non-null, orphan and cross-tenant links; test the unchanged historical SQL's actual behavior separately from the planned refusal policy. Test concurrent changes, partial pre-existing columns/indexes and rollback/no data loss.
- #31 individually missing each check; each wrong expression/NOT VALID/no-inherit; invalid data and atomic rollback; valid no-op; equivalent schemas with and without authenticated execution evidence. #32 malformed predecessor FKs, pre-existing protections, disabled/wrong triggers, DML and TRUNCATE protection and privilege bypass expectations.
- Ledger absent/valid/complete; every gap, unknown and missing file, reordered/duplicate manifest, duplicate successes/IDs, checksum mismatches, unfinished and rollback-only, retry after rollback, rollback after success, conflicting timestamps and baseline-origin provenance. Schema/ledger disagree => no plan or writes. Verify native Prisma 5.17.0 row behavior and checksums on fresh disposable server.
- Two-session/race suite on real PostgreSQL: duplicate adoption, cooperative migration lock wait, non-cooperating DDL (existing table/index/constraint/trigger/function, enum and new table), ledger mutation after plan, application traffic and privileged bypass; empty/legacy/SaaS/pending paths, network failure and transaction rollback. Passing means blocked/refused with zero new baseline rows or fully verified serialized success—not merely detecting drift after commit. Demonstrate operational exclusion under supported roles and fail closed when unavailable.
- Test documented maintenance lock continuity across separately launched Prisma pending deploy, direct connection/pooler rejection, crash/restart/backup readiness and no unsafe commands emitted. Run existing test suites and manifest/EOL checks after implementation; do not skip failing assertions or claim PGlite substitutes for real PostgreSQL.

## 12. Phase 1.6A acceptance criteria

All 33 migration effects, guards, DML and lifecycles are independently mapped and reviewed, all supported prefixes/equivalences verified, exact source/manifest/provenance checked; no partial or wrong-definition schema passes; ledger histories and contradictions resolve as above; unsupported states fail without commands; explicit exclusion/maintenance protocol is enforceable and independently proven in concurrent real-PG tests; pinned Prisma engine interoperability passes; #19 risks and #22 policy decided with authorized remediation; CLI and indirect consumers remain safe until reviewed enabling; no remote database evidence or production adoption is implied by disposable tests. All regressions must pass with failures surfaced.

## 13. Remaining risks, unresolved decisions and final gate

1. **Registry completeness:** exact per-effect mapping and independent review for #1–#23 is not finished. Evidence needed: reviewed complete registry reconciled statement-by-statement including dynamic/conditional effects, with per-object expected definitions and supersession. The table above is not that registry.
2. **Enforceable exclusion:** no evidence that all supported environments can deny non-cooperating DDL, including pre-existing and privileged sessions, throughout baseline and pending deployment. Evidence needed: signed maintenance/privilege design plus real PostgreSQL multi-session proofs; otherwise adoption stays disabled.
3. **#19:** no authorized decision on mismatch remediation or whether any forward corrective migration is warranted; safe pre-execution controls and any data provenance must be specified and independently tested. Historical data cannot be reconstructed from SQL.
4. **History evidence:** acceptable authenticated evidence and process for #7/#12/#31 and previously baselined rows have no approved provenance policy. Evidence needed: named accountable authority, trustworthy evidence requirements and an auditable refusal/decision design; schema or mutable data is insufficient.
5. **#22 and version support:** product owner must decide if DB-level append-only enforcement is required; supported PostgreSQL versions and exact Prisma 5.17.0 interoperability need explicit scope and disposable-engine tests, including canonical definition/search_path behavior.

**NOT READY — SPECIFIC BLOCKERS REMAIN**
