# Stage 1E-A — Critical migration effect reconciliation

**STAGE 1E-A INCOMPLETE — SPECIFIC EFFECTS REMAIN**

No independent reviewer or separate agent was available. The author did not independently approve this work. All focused entries remain **NOT INDEPENDENTLY REVIEWED**, and these migrations are not ready for semantic probe design. The work below is partial source reconciliation, not a completion certificate. No database was contacted; no migrations, baseline, or adoption commands were executed. No historical SQL, application, tests, configuration, or CLI were changed.

## Starting state and identities

Branch `arena/ecad8ce8-hotel-management-saas`; HEAD `f5b1593c77ec5eb5cb53daa3fe01d610ea6602d2`. The status listed at the end was recorded before changing the registry or creating this report. Registry at start: `schema_version: 1`, status `REGISTRY INCOMPLETE — SPECIFIC EFFECTS REMAIN`, SHA-256 `9989b2f8bcecc146ba9aa4d480d1d3ab2e41b8df37852a5762759cddd9f5b60c`.

| Migration | Raw SQL SHA-256 | Original relevant IDs |
|---|---|---|
| #13 `20261008123000_multi_tenant_saas_init` | `1699ad5263e6870210b92292bfde03aa10fb173f3ca4d39a59036a00f602663a` | `M13-S001-E001`–`M13-S212-E001`, with `M13-S006-E001`–`E015` and `M13-S007-E001`–`E009`; 234 entries |
| #18 `20261029120000_add_pos_charge_to_room_idempotency` | `9def0c0754c81f821ac6842ae33eda8153c1473c0c564aa3098c97c0b9dd377e` | `M18-S001-E001`–`E003`, `M18-S002-E001`, `M18-S003-E001`; 5 entries |
| #19 `20261029130000_add_tenant_composite_join_fks` | `f2c5e918f612eb6ce7e5a1aaa12315821ef5f881ffb3c64dc77b472806abfab8` | `M19-S001-E001`–`M19-S041-E001`; 41 entries |

Updated registry retains `schema_version: 1` and adds revision `1E-A-partial-2026-11-03`; SHA-256 `8c9549d0dfa001ae05281e9d502fb9fa0be3da9ac759565d6574b88e005d8ec5`. The release manifest and all three raw SQL hashes still agree; the modified working-tree manifest is not proof of provenance.

## #19 direct source findings

SQL is unqualified unless stated otherwise; effective namespace depends on search path and is not established by static SQL. Four child tables get guarded nullable `TEXT hotelId` additions, data updates, and then unguarded `SET NOT NULL`. Existing columns are not definition-checked by `IF NOT EXISTS`. Each paired index creation is also `IF NOT EXISTS`, which does not establish that an existing same-named object has the correct table, uniqueness, keys, or definition. The constraints are dropped by name if present and then added anew, not merely accepted by name. The FK ADD statements omit `NOT VALID` and therefore successful creation validates existing rows; parent keys are assumed available and must independently be verified. PostgreSQL failures and transactional boundaries must not be inferred as a complete operational rollback guarantee from this source alone.

| Child and authoritative assignment | Column / UPDATE / NOT NULL lines | Relationships after successful FK additions | Before/after data effect |
|---|---|---|---|
| `ReservationRoom` ← `Reservation` | 132 / 136–140 / 142 | Reservation `(reservationId, hotelId)` CASCADE/CASCADE, Room `(roomId, hotelId)` RESTRICT/CASCADE, lines 149–156 | Matching reservation's `hotelId` replaces child value when distinct; unchanged if equal; missing parent not updated. |
| `Recipe` ← `MenuItem` | 162 / 164–168 / 170 | MenuItem `(menuItemId, hotelId)` RESTRICT/CASCADE, lines 176–179 | Matching menu item's tenant replaces distinct child value; missing parent not updated. |
| `RecipeIngredient` ← `Recipe` | 185 / 187–191 / 193 | Recipe `(recipeId, hotelId)` CASCADE/CASCADE, InventoryItem `(inventoryItemId, hotelId)` RESTRICT/CASCADE, lines 198–205 | Matching recipe's current tenant, itself backfilled above, replaces distinct child value; missing parent not updated. |
| `OrderItem` ← `Order` | 211 / 213–217 / 219 | Order `(orderId, hotelId)` RESTRICT/CASCADE, MenuItem `(menuItemId, hotelId)` RESTRICT/CASCADE, lines 224–230 | Matching order's tenant replaces distinct child value; missing parent not updated. |

In all four UPDATEs, `IS DISTINCT FROM` matches NULL/non-NULL differences **and non-NULL mismatches**. Thus a pre-existing non-NULL child tenant can silently be replaced; comment lines 134–135 claiming a row cannot move tenants is contradicted by the SQL. A non-NULL child can also be changed to NULL if a matching parent has NULL; two NULLs are not distinct. The later `SET NOT NULL` fails if any child value remains NULL. The migration itself does not record overwritten original values, so those values cannot be recovered from it. This report does not invent a recovery process.

Prechecks (29–126) compare Reservation to Room; MenuItem through Recipe to InventoryItem; and Order to an optional MenuItem. They raise on missing Reservation/Room, Recipe/MenuItem/InventoryItem for ingredient rows, missing Order, missing referenced non-NULL MenuItem, or the respective detected parent-tenant mismatch. `<>` yields unknown for NULL, so NULL tenant comparisons are not counted as cross-tenant by those expressions. An orphan Recipe with no ingredient is not caught by the ingredient-specific precheck; later backfill/NOT NULL/FK behavior depends on its data. A NULL OrderItem menuItemId is intentionally excluded from the menu precheck; the normal composite FK permits a nullable component. None of the prechecks compares an already existing child `hotelId` against its authoritative parent. These branches now have individual provisional registry entries; they and the encompassing DO containers still require independent reconciliation.

## #18 direct source findings

Lines 18–21 guarded-add three nullable TEXT columns on `Order`, with no specified defaults. Lines 26–27 guarded-create a unique, non-partial index on `(hotelId, idempotencyOperation, idempotencyKey)`; absent pre-existing incompatible definitions and with ordinary PostgreSQL NULL-distinct behavior, NULL-containing keys do not collide. The guard does not prove same-name equivalence, and existing data can make index creation fail. Lines 35–60 query only `conname` and `conrelid`: if absent they add a CHECK requiring either all three values NULL, or all three non-NULL and each `btrim(value) <> ''`; if present they do nothing even if it has the wrong type, definition, or validation state. No explicit DML occurs. The three column entries, index entry, and two branch candidates were updated, but the DO container remains unresolved and full semantic/independent review is outstanding.

## #13 direct source findings

Lines 7–45 create five enums, Hotel and HotelMembership, their columns, PKs, and indexes. Lines 50–51 insert the `legacy-hotel`; lines 56–75 add nullable `User.platformRole`, insert memberships from existing users (ADMIN → HOTEL_OWNER and other listed role labels map to their matching roles), drop `User.role`, and drop `RoleName`. Lines 79–117 add 19 nullable tenant columns and assign `legacy-hotel` to all existing rows. Lines 119–136 set 18 of these columns NOT NULL: **AuditLog.hotelId is excluded and remains nullable** in #13. Lines 138–158 alter Notification and AuditLog, including the notification rename and audit entity/metadata transformation; lines 163–178 reassign duplicate category references and delete duplicate categories. Lines 182–190 drop nine old indexes; lines 193–248 create tenant indexes; lines 252–365 replace or add FKs, including membership and audit relations. No IF EXISTS or IF NOT EXISTS guard appears in this migration's SQL; successful execution is not inferred from current schema/data. DML is not provable by catalog observation.

The registry now identifies the `RoleName` drop, nine named dropped indexes, `Notification.body` → `message` rename, and AuditLog.hotelId nullable definition. The numerous other #13 candidates are not fully reconciled: exact inline constraints, source-element line ranges, catalog definitions, and later supersessions require raw-source review. In particular, #19 later replaces the #13 ReservationRoom and OrderItem single-column FKs; #32 changes audit foreign keys. These observations are not an exhaustive supersession map.

## Validation, discrepancies, and remaining work

- Added **9** provisional branch records: two for #18, seven for #19. Corrected/enriched **54** existing focused entries (12 in #13, four in #18, 38 in #19), plus evidence-status annotations on the remaining focused entries. Original IDs were retained; DO parent containers are retained and are not extra proven effects.
- Focused total is **289 provisional records**, all marked `UNRESOLVED` and `NOT INDEPENDENTLY REVIEWED`. Actual independent effect total remains unknown. All three migrations remain incomplete.
- Raw SQL was parsed statically again. Checks passed for 33 ordered migration identities, manifest and registry hashes, unique IDs, required field keys, line bounds, top-level statement representation and no entry marked COMPLETE. `git diff --check` passed. Key presence and valid bounds do not establish exact element mappings, semantic completeness, branch coverage or probe correctness.
- Independent reviewer discrepancies: **unknown**, because no independent review occurred. Author-observed discrepancies include #19's misleading non-overwrite comment and previously unidentified #13 drops/rename. These are not independent-review findings.
- Unreconciled: every #13 statement/inline effect still needs full per-object semantic, precise line and later-supersession review; #18 DO guard branches and exact catalog checks need independent verification; #19's three DO blocks, all nested conditions, null/orphan edge cases, every index/FK and supersession need independent verification. Existing unresolved DO container entries are intentionally retained. Exact definitions and catalog checks elsewhere remain incomplete, not approved merely because source text is present.
- Next: independently inspect the original three files, reconstruct all effects and branches separately, compare to registry, document discrepancies and correct missing definitions/line mappings/supersessions. Do not begin probe implementation or enable the CLI.

## Starting working-tree status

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
?? docs/phase-1-6a-stage-1c-architecture-decision.md
?? docs/phase-1-6a-stage-1d-blocker-closure.md
?? docs/phase-1-6a-stage-1e-registry-review.md
?? docs/pricing-constraint-repair-review.md
?? lib/payment-reference.ts
?? lib/platform-currency.ts
?? lib/platform-lifecycle.ts
?? prisma/migration-effect-registry.json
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
