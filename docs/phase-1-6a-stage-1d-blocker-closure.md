# Phase 1.6A — Stage 1D blocker closure

## Decision and scope

**NOT READY — SPECIFIC BLOCKERS REMAIN.** This report closes several policy choices conservatively, but does not claim the requested independent complete registry has been produced or reviewed. In particular, migration-by-migration source listings and probe-family descriptions are not a statement/branch/object-level registry. No independent reviewer signed off such a registry in this stage. It would be unsafe to declare readiness on that basis.

Branch `arena/ecad8ce8-hotel-management-saas`, HEAD `f5b1593c77ec5eb5cb53daa3fe01d610ea6602d2`; inspection is of the existing working tree, including modified manifest and previously untracked migrations #31–#33. No database was contacted, no migration or baseline was executed, no secrets were inspected, and the CLI's unconditional stop remains unchanged. This is a proposal for later separately authorized work, not deployment authorization. SQL below is **not run** and is not permission to connect to any database.

## 1. #19 tenant-integrity decision

**Requirement adopted:** never silently replace an existing non-null child tenant ID that differs from its authoritative parent. Migration `20261029130000_add_tenant_composite_join_fks/migration.sql` lines 132–140, 162–168, 185–191 and 211–217 use `IS DISTINCT FROM` and can overwrite a non-null mismatch. Its prechecks at 29–126 compare related parents and find orphans; they do not compare existing child tenant IDs. The safety requirement is **not currently enforced by the historical SQL**. Do not rewrite it. Any proposed deployment or retry of #19 on a partial or unusual schema is prohibited unless a separately authorized gate safely excludes writes and proves no such mismatch can occur until the historical operation completes. A later migration cannot prevent an earlier rewrite or reconstruct the original values.

The authoritative relationships are `ReservationRoom → Reservation`, `Recipe → MenuItem`, `RecipeIngredient → Recipe`, and `OrderItem → Order`. For the ingredient relationship, Recipe's `hotelId` is the immediate authoritative parent when present, but its correctness must also be checked against MenuItem. These checks are not interchangeable with cross-tenant checks for the other parent of a join.

### Diagnostic prerequisites

Queries below are read-only design artifacts; none was executed or runtime-validated. They assume the public schema and exactly the column names in the SQL. Before use under separate authorization, independently identify the database, schema and exact partial state, verify all relation identities/column definitions, use a role that can see **all** affected rows including rows otherwise hidden by row-level security, and establish a consistent data snapshot and exclusion of writers. Lack of privileges, RLS visibility, missing parent tenant IDs, NULL authoritative tenant IDs, concurrent writers or query errors means **unknown/refuse**, not zero mismatches. Protect outputs because tenant IDs and row IDs can be sensitive.

For a genuinely pre-#19 database any of the four child `hotelId` columns may not exist. First inspect catalog presence with the query below; do not run a mismatch query referencing a missing column. `RecipeIngredient → Recipe` additionally requires `Recipe.hotelId`; if it is absent, inspect the MenuItem linkage and treat immediate-parent comparison as unavailable until a separately reviewed safe process establishes it. A missing child column means no existing child value to overwrite, **not** that the overall schema is safe or that an existing column is correctly defined.

```sql
SELECT c.table_name, c.column_name, c.data_type, c.is_nullable, c.column_default
FROM information_schema.columns AS c
WHERE c.table_schema = 'public' AND c.column_name = 'hotelId'
  AND c.table_name IN ('ReservationRoom','Recipe','RecipeIngredient','OrderItem',
                       'Reservation','MenuItem','Order','Room','InventoryItem')
ORDER BY c.table_name;
```

### Exact existing non-null mismatch queries

Run the individual query only when its referenced `hotelId` columns exist and parent visibility has been verified; separately reject NULL parent IDs and all orphans. Each returns existing non-null child IDs that differ from its actual parent. `IS DISTINCT FROM` deliberately catches a NULL parent too; NULL parents are not a valid resolution.

```sql
-- ReservationRoom → Reservation
SELECT rr.id, rr."reservationId", rr."hotelId" AS child_hotel, r."hotelId" AS parent_hotel
FROM public."ReservationRoom" rr JOIN public."Reservation" r ON r.id=rr."reservationId"
WHERE rr."hotelId" IS NOT NULL AND rr."hotelId" IS DISTINCT FROM r."hotelId";

-- Recipe → MenuItem
SELECT rec.id, rec."menuItemId", rec."hotelId" AS child_hotel, mi."hotelId" AS parent_hotel
FROM public."Recipe" rec JOIN public."MenuItem" mi ON mi.id=rec."menuItemId"
WHERE rec."hotelId" IS NOT NULL AND rec."hotelId" IS DISTINCT FROM mi."hotelId";

-- RecipeIngredient → Recipe; requires both RecipeIngredient.hotelId and Recipe.hotelId
SELECT ri.id, ri."recipeId", ri."hotelId" AS child_hotel, rec."hotelId" AS parent_hotel
FROM public."RecipeIngredient" ri JOIN public."Recipe" rec ON rec.id=ri."recipeId"
WHERE ri."hotelId" IS NOT NULL AND ri."hotelId" IS DISTINCT FROM rec."hotelId";

-- OrderItem → Order
SELECT oi.id, oi."orderId", oi."hotelId" AS child_hotel, o."hotelId" AS parent_hotel
FROM public."OrderItem" oi JOIN public."Order" o ON o.id=oi."orderId"
WHERE oi."hotelId" IS NOT NULL AND oi."hotelId" IS DISTINCT FROM o."hotelId";
```

### Exact orphan and cross-tenant queries

The first four queries do not depend on the new child tenant columns. `OrderItem.menuItemId` is nullable, so NULL is allowed; a non-NULL reference to a missing MenuItem is not. The last three compare the two authoritative related parent tenants, and include NULL tenant IDs as anomalous. Even where a foreign key should make an orphan impossible, inspect rather than assume it is present or valid.

```sql
-- Orphans: each result row identifies the relationship and child ID.
SELECT 'ReservationRoom' AS child, rr.id
FROM public."ReservationRoom" rr
LEFT JOIN public."Reservation" r ON r.id=rr."reservationId"
LEFT JOIN public."Room" rm ON rm.id=rr."roomId"
WHERE r.id IS NULL OR rm.id IS NULL
UNION ALL
SELECT 'Recipe', rec.id
FROM public."Recipe" rec LEFT JOIN public."MenuItem" mi ON mi.id=rec."menuItemId"
WHERE mi.id IS NULL
UNION ALL
SELECT 'RecipeIngredient', ri.id
FROM public."RecipeIngredient" ri
LEFT JOIN public."Recipe" rec ON rec.id=ri."recipeId"
LEFT JOIN public."MenuItem" mi ON mi.id=rec."menuItemId"
LEFT JOIN public."InventoryItem" ii ON ii.id=ri."inventoryItemId"
WHERE rec.id IS NULL OR mi.id IS NULL OR ii.id IS NULL
UNION ALL
SELECT 'OrderItem', oi.id
FROM public."OrderItem" oi
LEFT JOIN public."Order" o ON o.id=oi."orderId"
LEFT JOIN public."MenuItem" mi ON mi.id=oi."menuItemId"
WHERE o.id IS NULL OR (oi."menuItemId" IS NOT NULL AND mi.id IS NULL);

-- Reservation and room must belong to the same non-null tenant.
SELECT rr.id, r."hotelId" AS reservation_hotel, rm."hotelId" AS room_hotel
FROM public."ReservationRoom" rr
JOIN public."Reservation" r ON r.id=rr."reservationId"
JOIN public."Room" rm ON rm.id=rr."roomId"
WHERE r."hotelId" IS NULL OR rm."hotelId" IS NULL
   OR r."hotelId" IS DISTINCT FROM rm."hotelId";

-- Recipe's MenuItem and the ingredient's InventoryItem must agree.
SELECT ri.id, mi."hotelId" AS menu_hotel, ii."hotelId" AS inventory_hotel
FROM public."RecipeIngredient" ri
JOIN public."Recipe" rec ON rec.id=ri."recipeId"
JOIN public."MenuItem" mi ON mi.id=rec."menuItemId"
JOIN public."InventoryItem" ii ON ii.id=ri."inventoryItemId"
WHERE mi."hotelId" IS NULL OR ii."hotelId" IS NULL
   OR mi."hotelId" IS DISTINCT FROM ii."hotelId";

-- A non-null OrderItem menu reference must share its order's tenant.
SELECT oi.id, o."hotelId" AS order_hotel, mi."hotelId" AS menu_hotel
FROM public."OrderItem" oi
JOIN public."Order" o ON o.id=oi."orderId"
JOIN public."MenuItem" mi ON mi.id=oi."menuItemId"
WHERE oi."menuItemId" IS NOT NULL AND
  (o."hotelId" IS NULL OR mi."hotelId" IS NULL OR o."hotelId" IS DISTINCT FROM mi."hotelId");

-- Even an OrderItem with no menu item requires a non-null authoritative tenant.
SELECT oi.id FROM public."OrderItem" oi
JOIN public."Order" o ON o.id=oi."orderId" WHERE o."hotelId" IS NULL;
-- Every Recipe needs a non-null MenuItem tenant, even when it has no ingredients.
SELECT rec.id FROM public."Recipe" rec
JOIN public."MenuItem" mi ON mi.id=rec."menuItemId" WHERE mi."hotelId" IS NULL;
```

A future implementation must also enumerate valid NULL child values before population and ensure all parent/link checks are clean. If Recipe's tenant is NULL, an ingredient whose tenant is already non-null cannot be accepted merely because the MenuItem agrees: determine the complete chain under the approved safe process and refuse ambiguity.

### Remediation and evidence

1. **Stop and isolate.** No automatic UPDATE, deletion, retry or baseline on any mismatch, orphan, inaccessible row, unsupported partial schema or unverified exclusion. An operator must preserve a verified recoverable backup and a tamper-evident, encrypted, access-controlled pre-change record: target identity, schema/ledger and SQL checksums, role/visibility assumptions, transaction snapshot/time, exact queries and complete counts, affected child IDs and old/new candidate tenant IDs, parent and related IDs, owner/security review, approvals and retention policy. Do not expose row data or credentials in reports.
2. **Investigate individual rows.** Tenant owner and a separately authorized data-integrity/security reviewer determine whether the child, parent or relationship is wrong using contemporaneous evidence. No bulk assumption that the parent is always the correct real-world owner. Preserve originals; approve a separately scoped correction with rollback and audit trail. Never rewrite historical migration SQL or fabricate old tenant values.
3. **Only after clean validation**, use a reviewed guarded procedure with writer exclusion and a continuously held safety boundary, rechecking the exact data before any operation. Populate only NULL child IDs from validated non-null parents; never overwrite non-null mismatches. Then establish and validate intended composite FKs and constraints using an independently reviewed deployment plan. This is not a tested substitute for #19, and the historical file still needs a separately approved safe execution strategy. If the boundary cannot be maintained across it, do not run #19.
4. **Forward migration decision:** no forward corrective migration is established as necessary by source alone. A post-#19 migration cannot prevent this earlier overwrite and cannot recover lost values. A future additive migration may be justified only after approved evidence establishes a durable remaining defect and a compatibility/data-preservation plan; none is created or authorized here.

### Required tests (future; not run)

For each of the four relationships: clean matching non-null IDs remain unchanged; a valid NULL child is populated from the correct non-null parent only after every link and tenant check passes; a non-null mismatch causes the **proposed gate** to refuse, with all child and parent rows, ledger and schema unchanged; NULL authoritative parent, orphan, and a secondary parent in a different tenant refuse unchanged. Test missing child/Recipe columns and malformed lookalikes without interpreting query errors as zero. Test multiple rows, mixed clean/bad rows, optional NULL OrderItem.menuItemId, orphan Recipe without ingredients, and cross-tenant ingredient/room/menu. Test a concurrent writer between precheck and execution; enforce exclusion or assert refusal and zero changes. On disposable PostgreSQL separately demonstrate the historical SQL's actual mismatch-overwrite behavior; do not write a false test asserting historical #19 already refuses it. Prove any future safe gate remains effective over its whole transaction/session boundary and preserves a pre-change snapshot.

## 2. #22 reservation extension append-only decision

**Source facts:** The table is `ReservationExtension`, not a separate `ReservationExtensionHistory` model. `prisma/migrations/20261101120000_add_reservation_extension_history/migration.sql` lines 11, 20–79 describe an append-only financial record, but create no UPDATE/DELETE/TRUNCATE-blocking trigger. `app/api/reservations/[id]/extend/route.ts` 130–137, 235–252 reads and inserts extension rows; its transaction also records the folio charge and audit event. `app/api/reservations/[id]/route.ts` 349–351 and 398–411 refuses deletion of a reservation with extension history. A source search of application code found no direct `reservationExtension.update`, `updateMany`, `delete`, `deleteMany` or `upsert` call, but this is not a proof against dynamic SQL, future code or privileged writers. `scripts/verify-reservation-integrity.mjs` lines 132 and 345 explicitly DELETE extension rows for disposable fixture cleanup.

`proposals/runtime-role.sql` lines 19–64 grants the proposed role UPDATE and DELETE on ReservationExtension; it does not explicitly grant TRUNCATE. The proposal is NOLOGIN and explicitly not proven deployed. Effective TRUNCATE, UPDATE and DELETE can still come from ownership, PUBLIC, role inheritance, other grants or SECURITY DEFINER paths. Current actual roles and privileges are **unknown**, not verified: no database was contacted. Owners/privileged operators can change protections.

**Recommendation:** preserve extension rows as financial/data-integrity evidence; application-path discipline alone is insufficient against other database writers. Require an independently verified database-level ordinary-runtime boundary (SELECT/INSERT only, no effective UPDATE/DELETE/TRUNCATE or bypass; ownership and inherited grants checked). A trigger can be defense in depth, but is not yet justified as the only possible mechanism, cannot bind a privileged owner, and would break fixture cleanup and possibly authorized retention/correction operations. Require owner/security approval of append-only scope, retention and correction/export process before choosing a role-only boundary or additive trigger migration. Do not claim legal or regulatory obligations. No migration or role changes are approved here.

**Acceptance tests:** normal extension insert, read, duplicate protection, financial transaction rollback and reservation deletion refusal continue to work; effective runtime-role UPDATE/DELETE/TRUNCATE and indirect privilege escalation fail; audit/maintenance roles follow an approved correction/retention process; inherited/PUBLIC grants and SECURITY DEFINER bypasses are tested; privileged bypass is explicitly demonstrated/documented, not claimed impossible; isolated fixture cleanup is redesigned or isolated without weakening production protection; existing records/amounts remain unchanged. Real roles require separate explicit authorization and verification; no test in this stage establishes deployed grants.

## 3. Strict provenance policy

**Fail-closed default, adopted for the proposed planner:** schema resemblance and mutable data are not proof of #7/#12 execution. A baseline-created ledger row is an assertion, not execution proof. #31 also needs actual history because healthy #30/#31 schemas can coincide. Unknown, conflicting, unavailable or unverifiable evidence means **AMBIGUOUS; no baseline or pending commands and no automatic replay**. No human may waive that rule by marking a guessed migration applied.

**Evidence that may be accepted after independent authentication:** (a) an unmodified Prisma ledger with one coherent contiguous successful prefix and exact source checksums, accompanied by trustworthy evidence that the relevant rows were created by the actual migration engine rather than baseline/import/forgery; or (b) a contemporaneous, tamper-evident deployment record from an independently controlled system identifying the exact target, migration name and raw checksum, successful execution/outcome, timestamps and transaction/recovery context, corroborated by the corresponding preserved engine records. A raw checksum proves file identity, not execution; plain logs, a copy of a ledger row, screenshots, an owner assertion alone or mutable table contents are insufficient. Failed/rolled-back attempts and baseline-origin entries must be separately explained and cannot count as success. A successful retry counts only with a resolved earlier failure and independently consistent evidence.

**Proposed authorization, not an invented existing approval:** a named system/data owner authorizes the target-specific change; an independent database/security custodian verifies evidence and provenance; the operator has no unilateral power to resolve ambiguity. The evidence bundle is retained in an access-controlled, tamper-evident repository with content hashes, database identity without credentials, migration SQL digest, provenance chain, reviewer identities, decision and timestamps, and retention period approved by the owner. References to evidence, not sensitive row contents or secrets, belong in the change record. **Human decision still required:** approve named roles, an evidence-retention duration and whether alternative records in (b) are acceptable. Until then only trustworthy engine-origin ledger evidence meeting (a) may be considered; lacking that, refuse. This report does not claim the policy has received human approval.

## 4. Concurrency feasibility decision: B

**Automated adoption is unsupported in any environment where exclusive maintenance and DDL exclusion cannot be established and maintained.** `docs/production-deployment-checklist.md` proposes separate runtime and migration roles; `proposals/runtime-role.sql` is a draft, not proof of actual provider roles. `docs/audit-protection-rollout.md` explicitly calls for independent role/pooler verification. No platform or live role was inspected.

| Actor | Necessary condition; current evidence |
|---|---|
| Existing sessions | Drain/terminate all non-authorized sessions, including pooled connections, and prove they cannot continue; provider capabilities and permission are unverified. |
| New sessions | Block/restrict non-authorized connections and role assumption throughout the window; operational mechanism is unverified. |
| Application roles | Pause traffic and verify effective grants, inherited/PUBLIC rights and ownership; proposed runtime role is not proof of the deployed role. |
| Migration/adoption roles | One controlled operator/session, all migration automation paused; cooperative advisory lock can serialize participants only. |
| Database owner | Can alter owned objects or grant access; separately accountable owner must stay out of the window, and enforcement/verification is not proven. |
| Superusers/privileged operators | Can bypass ordinary database safeguards; PostgreSQL advisory or table locks do not categorically prevent their DDL. Operational prohibition requires separately verifiable administrative controls; absent proof refuse. |
| Scheduled jobs/CI/provider automation | Disable or exclude, drain in-flight jobs and demonstrate no reconnect/DDL, including outside the application; currently unverified. |

Table locks and a transaction protect only specified existing relations and transactional writes; they do not create a universal PostgreSQL schema lock. An MVCC snapshot or final read does not prevent a non-cooperating change after the read. A failed revalidation must leave zero new baseline rows. Any future protocol must verify the full catalog and ledger inside its write transaction and maintain exclusion through any separate pending deployment; otherwise no automated operation. A disposable multi-session test must establish block/refusal for new objects, existing DDL, role bypass, changed ledger and simultaneous adopters; unverified environments remain unsupported even if cooperative tests pass.

## 5. Registry status

**Not complete, not independently reviewed.** Stage 1C provides a useful #1–#33 migration-level scope and detailed proposed mapping for #24–#33, but neither it nor the source-transcription appendix proves that every statement, conditional branch, table, column, default, type, enum, index, constraint, FK, function, trigger, DML, absence and supersession has an exact independently reviewed catalog probe. In particular, #1–#23 still lack the requested per-effect registry; #24–#33 mapping also needs independent reconciliation and executable semantic predicates. This stage did not manufacture review status. Source and checksums must be rechecked at registry-build time against the current reviewed manifest, including untracked #31–#33.

A registry is complete only after two distinct reviewers reconcile every actual SQL statement and DO/EXECUTE branch to entries containing migration name and raw SHA-256, exact line/operation and namespace/object, before/after semantics, exact catalog query plus expected results, data/history evidence, later changes/removals, and reviewer/date. Every omitted or unparseable statement must block completeness; parser output is an aid, not independent review. The Stage 1B appendix supplies line-numbered source; it is not the registry. No independent reviewer or sign-off was available in this stage.

## 6. Remaining implementation work packages

1. **Evidence/decision package, before implementation:** complete the independent object/branch-level registry for all 33, and obtain second-review sign-off; approve provenance custodians and retention, decide #22 role/trigger and retention policy, and authorize the exact #19 pre-execution gate and any separately justified remediation. Define supported PostgreSQL/Prisma versions.
2. **Controlled implementation, only after gate and separate authorization:** implement fail-closed registry and exact definition probes, cumulative prefix/equivalence and history/ledger classifier; replace name-only behavior and ensure all planner consumers share the same refusal contract. Keep CLI disabled.
3. Implement and independently test #19 mismatch refusal/NULL-only procedure without changing historical SQL; do not execute pending #19 without a continuously enforced safety boundary. Any forward migration requires separate purpose, compatibility and authorization.
4. Implement/test a supported maintenance and transaction protocol, or explicitly deny automated adoption where exclusion cannot be guaranteed. Cover empty, baselining and pending paths including separate Prisma sessions.
5. Run isolated real-PostgreSQL and pinned Prisma engine tests, full regression/manifest checks and independent safety review before any separate enablement decision. No implementation begins during this stage.

## 7. Test acceptance and human authorization

Required acceptance includes all #19 and #22 cases above; every prefix #0–#33; all exact object properties and wrong same-name definitions; partial/mixed/unknown/future objects; #7/#12/#31 ambiguous histories; failed and rolled-back ledger attempts, valid retry, duplicates, checksum mismatches, gaps and contradictory schema/ledger; and concurrent cooperative/non-cooperative DDL, empty and pending paths. Every failed guard must result in zero new baseline rows, and all protected data must remain unchanged. Real PostgreSQL and pinned Prisma tests must be independently verifiable on disposable systems; PGlite and synthetic vectors are supplementary only. These tests were not run here.

Human authorizations needed: accountable owner and independent reviewer identities, evidence acceptance/retention, #19 remediation and safe execution boundary, #22 retention/correction mechanism, supported environment/privilege controls, and eventual code implementation. No individual has been designated or approval claimed by this report.

## 8. Final gate — specific blockers and required evidence

1. **Complete independently reviewed registry:** produce and cross-sign the statement/branch/object-to-probe registry for all 33 migrations; include exact semantic queries and lifecycle reconciliation. Current reports are not sufficient.
2. **#19 safe execution:** design and test an enforceable pre-execution gate that forbids mismatched non-null overwrites through the entire historical migration, with approved evidence-preserving remediation; decide whether an additive correction is necessary only after its purpose is demonstrated.
3. **Provenance authorization:** appoint the owner and independent custodian, approve acceptable records and retention, and demonstrate refusal when provenance is insufficient; no invented ledger history.
4. **#22 policy:** approve the enforceable runtime boundary and retention/correction strategy, and resolve compatibility of fixture deletion. Actual deployed privileges remain unknown.
5. **Concurrency support boundary:** demonstrate enforceable maintenance and privilege controls for a specified supported environment on disposable PostgreSQL, or retain the explicit unsupported restriction. Verify pinned Prisma interoperability separately.

**NOT READY — SPECIFIC BLOCKERS REMAIN**
