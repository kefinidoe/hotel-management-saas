# Engineering baseline and first targeted correction

## Scope and starting state

Stage 1 is **in progress**, not a comprehensive repository certification. Before any changes, branch `arena/ecad8ce8-hotel-management-saas` at HEAD `f5b1593c77ec5eb5cb53daa3fe01d610ea6602d2` had substantial pre-existing tracked modifications and untracked files, including the Stage 1E registry and prior reports. The full `git status --short --untracked-files=all` was recorded in the execution transcript before editing. No unrelated changes were discarded.

Inspected package/tooling configuration, schema and migration inventory, API and page file maps, portions of auth/tenant/entitlement code, middleware, test configuration, architecture/testing documentation, migration-adoption stop, and selected restaurant endpoints and tests. Inventory: 71 route-handler files, 18 dashboard page files, 33 migration SQL files, and 120 existing test files at baseline. Next.js 15/React 18, TypeScript, NextAuth, Prisma 5.17, PostgreSQL and Vitest are in use. Server components and route handlers contain data access and business logic alongside shared `lib` services. Tenant selection is checked against server-side membership in the inspected context code; this is not proof that every query is isolated. `ARCHITECTURE.md` describes an older snapshot and should not be treated as current evidence.

## Findings and work

### FIXED AND VERIFIED (mocked route behavior): unsafe menu price conversion

`POST /api/menu` and `PUT /api/menu/items/[id]` used `Number(...)` as validation. In controlled route tests, null, booleans, blank strings and empty arrays were converted to zero or one; excess scale and amounts beyond `Decimal(10,2)` were accepted. This could create or update an unintended price, or produce database rounding/overflow failures. Before correction, the new test file showed 8 failures and 9 passes; its invalid-price assertions failed on POST first, so that run alone did not separately establish each PUT failure. Source inspection showed the same coercion in PUT.

Both routes now use shared `lib/menu-price.ts` validation accepting only number/nonempty string inputs representable as a non-negative finite Decimal(10,2) value. Zero remains valid; null, booleans, arrays, excessive scale and overflow are rejected before writes. Malformed and non-object JSON returns 400. Tenant and role checks remain before validation. The existing hotel-scoped update was preserved. Tests exercise both route handlers with mocked persistence and authorization; they do not prove database constraints or deployed behavior.

Files changed: `app/api/menu/route.ts`, `app/api/menu/items/[id]/route.ts`; files added: `lib/menu-price.ts`, `__tests__/restaurant/menu-price-validation.test.ts`, and this report. The changes do not rewrite legacy amounts or migrations.

### BLOCKED: migration adoption

CLI remains disabled (`adoptionProtocolVerified = false`). The registry remains incomplete and not independently reviewed; #19 may overwrite pre-existing non-null child tenant mismatches, data-only history cannot be inferred from schema, #31 may be schema-indistinguishable, and documented DDL/session-exclusion and pinned-engine verification remain unresolved. The CLI stop is not a universal prohibition on exported helpers or other tools. No new readiness claim or approval is made. #22 concerns `ReservationExtension` history; an append-only enforcement policy remains subject to approval and must not be confused with #32 `AuditLog` protections.

### NOT YET INVESTIGATED / residual risks

The majority of endpoints, service internals, role permissions, subscriptions, UI interactions, performance, and runtime workflows have not received end-to-end inspection. Full tenant isolation, database referential behavior, fee/tax/accounting consistency, audit guarantees, subscription concurrency, and mobile accessibility remain unverified. Schema describes the menu category composite relation but its effective deployed constraint was not examined. Notifications use a shared `isRead` on hotel-wide broadcast rows; whether per-recipient read state is required is a product question and has not been tested or changed. Two existing lint warnings concern an image element and reservation quote ref cleanup; neither was reproduced as a failure here. Documentation about older test counts and architecture is stale and not a current test result.

## Verification actually performed

- `tsc --noEmit --incremental false`: passed.
- `npm run lint`: passed with two existing warnings (`ImarishaLodgeBrand.tsx` and `CreateReservationModal.tsx`).
- Vitest: menu price, existing affected tenant-route and restaurant cart suites: **75 passed across 3 files**. Route/database dependencies in the relevant tests are mocked; no database was contacted.
- `git diff --check`: passed for tracked changes; new files are untracked and should also be reviewed normally.
- Production build not run: `npm run build` runs `prisma generate`; pinned native-engine availability was previously blocked, and production-build/runtime verification is not claimed. Full test suite was not run because some suites execute migrations or depend on databases, which this task forbids.

No database, including Supabase, staging or production, was contacted; no migration, baseline or adoption command was run; no deployment, push, merge or PR occurred. No independent reviewer was available or claimed.

## Next safe step

Continue Stage 1 inventory with a systematic static route/data-access and authorization map, then reproduce the highest-impact uncovered defect using isolated mocked tests. Maintain the migration-adoption stop and obtain independent review and explicit authorization before any adoption work. Do not represent the application as production ready on the strength of these targeted checks.
