# Phase 1.6A — Stage 1E registry review

**REGISTRY INCOMPLETE — SPECIFIC EFFECTS REMAIN**

This is a partial engineering artifact, not the requested complete registry and not safe as input to probe implementation or adoption. No independent reviewer or separate agent was available; the author has not approved their own work. **NOT INDEPENDENTLY REVIEWED.** All candidate entries are unresolved, not runtime-verified. The total number of actual independent effects is unknown.

## Source and method

Before starting, recorded branch `arena/ecad8ce8-hotel-management-saas`, HEAD `f5b1593c77ec5eb5cb53daa3fe01d610ea6602d2`, and full working-tree status; existing modified/untracked changes were preserved. Working-tree manifest and source are authoritative for this artifact, not evidence of deployment provenance. All 33 raw SQL files were parsed statically with pglast; top-level AST objects were split into table, column, table constraint, ALTER subcommand, enum, index, data, function and trigger candidates. Raw statements and parser-rendered candidate definitions are retained as review aids. Source ranges cover the enclosing statement and can include leading whitespace/comments; they are not precise element ranges. Inline column constraints are not decomposed. Procedural blocks, dynamic statements and other unhandled statements are preserved as unresolved containers rather than misrepresented as individual effects.

The current ledger, adoption script, existing adoption/schema tests and Stages 1/1B/1C/1D documentation were inspected for context; none establishes this registry's completeness. The CLI unconditional stop remains unchanged, and exported builders and other paths should not be mistaken for a universal lockout. No database was contacted and no migration or baseline command was executed. No runtime validation or tests were performed.

## Counts

- **982 provisional candidate entries**, including 20 unresolved statement containers; not a verified total effect count.
- Complete: **0**; incomplete: **0** under this artifact's mutually exclusive status labels; unresolved: **982**. Every migration coverage summary is incomplete.
- **501** parsed top-level statements; 20 top-level procedural/other statements have explicit unresolved containers. Their internal effects and branches are not enumerated.
- 19 candidate containers have no resolved object name; fields exist but unresolved/null values are not complete registry definitions.

| Object category | Candidate entries |
|---|---:|
| enum | 32 |
| table | 45 |
| column | 494 |
| constraint | 211 |
| index | 129 |
| data | 47 |
| unresolved_statement | 14 |
| unresolved_do_block | 6 |
| function | 2 |
| trigger | 2 |

| # | Migration | Candidate entries | Top-level statements | Explicit procedural/other unresolved statements |
|---:|---|---:|---:|---:|
| 1 | `20260915161717_init` | 231 | 58 | 0 |
| 2 | `20260919202946_add_guest_archive` | 1 | 1 | 0 |
| 3 | `20260920051027_add_inventory_recipes_purchases_wastage` | 62 | 19 | 0 |
| 4 | `20260927141709_add_inventory_item_active` | 1 | 1 | 0 |
| 5 | `20260929182000_add_room_is_twin` | 1 | 1 | 0 |
| 6 | `20261001120000_add_wastage_accountability` | 4 | 3 | 0 |
| 7 | `20261001140000_normalize_restaurant_menu_categories` | 13 | 13 | 0 |
| 8 | `20261001160000_add_dashboard_query_indexes` | 6 | 6 | 0 |
| 9 | `20261001180000_add_room_active_status` | 1 | 1 | 0 |
| 10 | `20261002090000_remove_room_is_twin` | 1 | 1 | 0 |
| 11 | `20261002090100_add_half_board_meal_plan` | 1 | 1 | 0 |
| 12 | `20261002090200_add_half_board_tariffs` | 1 | 1 | 0 |
| 13 | `20261008123000_multi_tenant_saas_init` | 234 | 212 | 11 |
| 14 | `20261012063000_add_payment_idempotency_key` | 2 | 2 | 0 |
| 15 | `20261014020000_add_payment_request_fingerprint` | 1 | 1 | 0 |
| 16 | `20261019000000_add_saas_subscription` | 28 | 9 | 0 |
| 17 | `20261027100000_add_membership_department` | 2 | 2 | 0 |
| 18 | `20261029120000_add_pos_charge_to_room_idempotency` | 5 | 3 | 1 |
| 19 | `20261029130000_add_tenant_composite_join_fks` | 41 | 41 | 3 |
| 20 | `20261031120000_add_pricing_engine` | 213 | 63 | 0 |
| 21 | `20261031160000_price_version_history` | 19 | 18 | 3 |
| 22 | `20261101120000_add_reservation_extension_history` | 29 | 9 | 0 |
| 23 | `20261104120000_inventory_request_ledger` | 13 | 4 | 0 |
| 24 | `20261107120000_auth_rate_limit` | 6 | 2 | 0 |
| 25 | `20261108120000_universal_meal_pricing` | 16 | 5 | 0 |
| 26 | `20261109120000_modular_pricing_opt_in` | 1 | 1 | 0 |
| 27 | `20261110120000_modular_pricing_snapshot` | 1 | 1 | 0 |
| 28 | `20261111120000_hotel_branding_logo_url` | 2 | 2 | 0 |
| 29 | `20261112120000_custom_rate_rules` | 34 | 8 | 0 |
| 30 | `20261113120000_unique_manual_subscription_payment_reference` | 1 | 1 | 0 |
| 31 | `20261114120000_repair_pricing_check_constraints` | 1 | 1 | 1 |
| 32 | `20261115120000_append_only_audit_log` | 1 | 1 | 1 |
| 33 | `20261116120000_payment_reference_reversals` | 9 | 9 | 0 |

## Separate static pass and limitations

A second author-run pass re-read the raw SQL bytes and re-parsed each file, comparing top-level statement numbers and counts with candidate entries. This is **not independent review** and does not prove semantic coverage: the same parser was used and procedural bodies were not decomposed. It cannot detect missing effects nested in a statement. No claim of independent sign-off is made.

Structural checks passed: 33 file identities match 33 registry identities and the working-tree manifest in order; each raw SHA-256 agrees with both; IDs are unique; required field keys exist; every line range lies within its file; each migration has a summary; every top-level statement has at least one candidate; and no entry or migration claims completeness. This checks field **presence**, not validity or completeness: unresolved placeholders and null names remain. A source-line bounds check is not proof of correct object-to-line mapping. Branch coverage, exact definitions, correct line mapping, completeness of supersession, and exact probe predicates **did not pass semantic review** and remain unresolved, not validated.

Registry SHA-256: `9989b2f8bcecc146ba9aa4d480d1d3ab2e41b8df37852a5762759cddd9f5b60c`

Working-tree manifest SHA-256: `97d17d2012611ca03d3aba64a44bdae3f1cae205d5fa8c29417de427165f556a`

All 33 SQL hashes match the manifest. The manifest is modified and #31–#33 are pre-existing untracked SQL files; matching does not establish trusted release provenance.

## Specific missing effects and interpretation

- #13: statement 17 and 91–99 are drops, statement 76 is a rename; object identity and absence/supersession are unresolved. #21 statements 3, 4 and 17 are drop operations. These 14 unhandled statements must be decomposed and definitions verified.
- #18 statement 3: guarded CHECK creation, including same-name wrong-definition behavior, is not decomposed. #19 statements 1–3: exception/precheck branches and their SELECT conditions are not decomposed. #31 statement 1: four pricing checks and each found/mismatched/absent branch and dynamic creation must be separate effects. #32 statement 1: two FK prechecks, two drop/re-add operations, collision guards, function and two triggers require individual entries and branch mapping.
- All CREATE TABLE inline column constraints, implicit objects and all ALTER operations require individual semantic reconciliation. The source-derived candidates do not establish exact before/after definitions, identifier namespace, catalog predicates or required absence; most later supersession fields are unresolved. Same-name wrong definitions must not pass.
- #5/#10 lifecycle is noted but must be integrated into full checkpoint state. #7/#12 DML and #31 repair history cannot be proven from a matching catalog or present data. #13 AuditLog.hotelId remains nullable. #19 can overwrite non-null tenant mismatches; the Stage 1D refusal requirement is not enforced by this registry.
- #22 ReservationExtension append-only policy remains unapproved. #21/#32 evolving FKs, functions and triggers; #25/#29 pricing checks, enum labels and indexes; and #30/#33 distinct reference normalization must each receive exact independently reviewed properties. #33 function and trigger bodies require exact semantic and binding verification.
- No independent comparison of every statement and branch was performed; incorrect definitions, line mappings and unrecorded supersession cannot be ruled out. Parser acceptance of a DO body does not parse PL/pgSQL and is not proof of inner SQL coverage.

## Remaining work and next package

Before probe implementation: finish a statement-, branch- and object-level registry from raw SQL, including dynamic SQL and inline effects; write exact before/after, namespace, catalog properties and absence requirements; trace every later modification; classify history-only evidence without inventing catalog proof; perform an independent raw-source reconciliation and correct all findings. Resolve separately the Stage 1D #19 safety gate, provenance approvers/retention, #22 policy and demonstrable DDL exclusion. Only then reassess the gate; native-engine and concurrency evidence also remain necessary for safe adoption.

**Next package:** complete and independently review the effect registry, beginning with #13 drops/rename, #18/#19 guarded/precheck branches and #31/#32 dynamic SQL, then reconcile all inline constraints and supersession. This is registry work, not authorization to implement probes or enable the CLI.

**REGISTRY INCOMPLETE — SPECIFIC EFFECTS REMAIN**
