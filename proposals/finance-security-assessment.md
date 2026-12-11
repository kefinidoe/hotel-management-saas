# Finance and security readiness assessment

## Verdict

**Not verified for production use.** This is a bounded, read-only assessment of the current working files, selected tests and selected Supabase catalog/aggregate data. It is not an independent audit, a complete authorization review, a reconciliation, or approval to onboard paying customers. No live records, roles, grants, schema, or settings were changed for this assessment. The user's Windows application runs merged main; this checkout has an older branch HEAD and a heavily divergent worktree, so the test results below are not a substitute for testing that deployed checkout.

## Prioritized findings and actions

### 1. Runtime database permissions and tenant isolation — release blocker; incomplete evidence

The live database does not have the proposed `hotel_saas_runtime` role. A subsequent owner-run, read-only connection using the Windows project's effective `.env` DATABASE_URL identified the database role as `postgres`: not superuser, but BYPASSRLS, CREATEDB and CREATEROLE; it has table UPDATE and DELETE privileges on AuditLog and SELECT on the Prisma migration ledger. Audit triggers were previously confirmed enabled and reject ordinary mutations; those privileges do not prove an audit mutation occurred or that the role can bypass every trigger. The already-running application process was not independently inspected, so its effective settings may differ from this separate shell. Inherited privileges, ownership, migration identity and access by other services remain to be assessed. Selected `Hotel`, `Guest`, `Reservation`, `Folio`, `FolioItem`, `User`, `HotelMembership`, `Payment`, `SubscriptionInvoice`, and `AuditLog` tables do not have RLS enabled. That does not by itself show an exposed endpoint: effective SELECT is denied to both `anon` and `authenticated` on these selected tables; INSERT/UPDATE/DELETE/TRUNCATE were also denied for those two roles on Payment, SubscriptionInvoice, AuditLog and the notification outbox. Other roles, column grants, views, functions, policies, schemas and connection paths were not comprehensively reviewed. Shared privileged connections depend on the server's tenant checks and are not a database tenant-isolation boundary.

**Closure:** identify the actual runtime and migration roles without collecting credentials; inventory effective access, inherited and PUBLIC grants, security-definer functions, operational writers and secrets exposure. Independently review least-privilege options and tenant isolation, including service/pooler constraints. Test the chosen role across all workflows on a restored disposable database and in the intended hosting environment before an owner-approved rollout. The existing `proposals/runtime-role.sql` is explicitly unapproved; do not apply it as-is. Its proposed denial of migration-ledger reads also conflicts with the `npm start` ledger check unless startup uses a separately reviewed identity or mechanism.

### 2. Historical finance, currency and external evidence — release blocker; reconciliation not performed

The selected live tables contain 15 Payment rows, 11 Folio rows, 30 FolioItem rows and zero SubscriptionInvoice rows at the time checked. Folio, FolioItem and Payment have no currency-named column; SubscriptionInvoice has one. This does not establish that every historical amount is wrong or that no other external evidence exists. It does mean the database fields checked alone cannot establish transaction-level currency provenance. Some application reports are explicitly estimates and must not be treated as independently reconciled accounts.

**Closure:** designate an accounting owner; inventory the historical records, applicable currency, charges, deposits, credits, reversals, corrections and opening/closing balances; compare with independently authorized source evidence and define exception handling, cutoff and approval. Explicitly decide mixed-currency and rounding treatment. Use fictitious/demo data where possible and do not rewrite or delete history as part of an assessment. Record whether historical data will remain demo-only. No financial totals were certified here.

### 3. Migration and writer review — release blocker; selected checks pass, broader verification open

The live Prisma ledger has 47 completed distinct entries, zero unfinished, and name/checksum digest `76186736b2682d13c0ac646e786cf485`, matching the locally checked 47-file manifest. The live catalog contains validated selected finite-value constraints for FolioItem, Payment and SubscriptionInvoice and the invoice/subscription tenant-integrity foreign key. There are zero subscription invoice rows, so zero invoice tenant mismatches is a vacuous data check, not a test against populated invoices. The AuditLog mutation and truncate-rejection triggers are enabled. These observations do not prove complete schema equivalence, protection against privileged role changes, correctness of all financial writers or independent migration review.

**Closure:** compare the complete deployed schema and migration effects with the reviewed release, perform independent migration/security review, and run native PostgreSQL concurrency and negative-path tests for all in-scope writers and runtime identities. Address any defects through separately approved changes and an authorized, backup-first rollout. The documented prior line-ending ledger normalization was a metadata repair, not proof of schema equivalence.

### 4. Financial workflow and authorization verification — release blocker; partial evidence

The user observed normal page reads and subscription restrictions; this does not prove successful reservation-to-checkout, refunds/credits accounting, POS, inventory, staff or reporting operations using actual authentication, permissions and intended runtime role. Manual subscription payment uses administrator attestation; it is not independent bank verification. Automated refunds and provider payouts are out of scope; historical reversals remain accounting entries.

**Closure:** prepare a role-by-role acceptance matrix and run end-to-end journeys on a disposable migrated database with fictional data and actual login/session handling, including cross-tenant denial, access expiry/recovery, payment idempotency, audit failure/rollback, simultaneous writers, checkout and report reconciliation. Record observed results and owner sign-off; never use a false payment against the live database. Additional production-environment verification is required.

### 5. Subscription notification operations — release blocker for enabling delivery

The live outbox currently has 25 PENDING, zero UNKNOWN and zero ACCEPTED records. RLS is enabled on that outbox and both selected Supabase API roles lack table SELECT and selected write privileges. Separately, an isolated PostgreSQL test exercised the actual manual activation function, invoice/audit/outbox and scheduler against Resend; the owner confirmed receiving one test email. The route's authorization was covered separately by mocked tests, not in that same real-provider journey. This is not evidence that all reminder/expiry scenarios, real owner addresses or live delivery are ready.

**Closure:** verify a domain and sender, securely configure secrets and the approved platform recipient, review all 25 records and current owner addresses before any delivery, and test each notice type and operator response to UNKNOWN results in an isolated setting. Establish an always-on supervised host, alerts and an auditable reconciliation process. A renewal can still race the provider call after the final state check; define operational handling. Keep live delivery disabled until reviewed and approved.

### 6. Recovery and deployment evidence — release blocker for production

A fresh owner backup was previously digest-verified and restored to isolated PostgreSQL; selected checks and migrations were rehearsed, and the source backup remains with the owner/Drive. This is evidence of one restore, not a current backup schedule, recovery-time target, independent retention or proof the eventual deployment host runs the pinned engine and approved runtime role. The scheduler on a personal computer stops when that computer or its window stops.

**Closure:** document backup ownership, schedule, retention, off-device access, restore procedure and periodic restore tests; verify the current backup before deployment. On the intended host verify build, pinned engine, configuration, operational role, startup ledger gate, monitoring and rollback plan. Avoid publishing secrets. Older readiness documents contain historical snapshots that predate the 47-migration deployment and the isolated provider test; do not follow their stale migration counts as current instructions.

## Evidence used

- Selected live Supabase read-only queries: 47 completed/distinct migrations, 0 unfinished; digest above; selected constraints, API-role grants, audit triggers and RLS catalog; selected row counts and 25 pending notifications. Project reported ACTIVE_HEALTHY. No credential values read.
- Current working-tree test run: 5 selected suites, 164 tests passed: global origin, database identity, database safety guard, manual subscription payment foundation and paid grace policy. Tests used mocks/pure logic as applicable; this sandbox used Node 22 although the project requires Node 24. Not a production-host or full-suite pass.
- Prior user-run Windows Prisma generation and migrated application startup; Prisma reported 13 migrations applied. Prior Windows manual-payment route mock suite: 11 passed. In an isolated PostgreSQL instance, the actual activation function and scheduler created a fictional paid invoice, audit and outbox event, and Resend accepted one test email which the user received. The test used fictional records and the disposable container was removed.
- Prior backup restoration and selected 79-check rehearsal preserved selected counts; this was not a complete drift, financial or authorization audit.

## Decision and sequencing

1. First identify actual runtime privileges and other writers (read-only); then design and test a least-privilege/tenant-isolation plan.
2. Establish accounting/currency provenance and reconcile in-scope records with the owner's designated evidence and policy.
3. Complete independent migration review and full workflow/security tests on a disposable database, then validate the intended runtime.
4. Configure provider, review queue and run controlled delivery tests only after approval; arrange supervised hosting, monitoring and recovery.

Each step's findings may require code or schema changes; none are authorized by this assessment alone. Preserve all test hotels and append-only audit protections.
