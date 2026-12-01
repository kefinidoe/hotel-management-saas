# Finance release readiness

Status: **not approved for production financial close, correction or provider refunds**. This is a concise release-gate summary, not a substitute for the detailed evidence in the product implementation register and independent review package.

## What is integrated

Reservation pricing, check-in/checkout, folios, payment and reversal, POS, inventory, expenses, reports and related recovery paths have application-side validation and scoped financial/link checks. Recent room API responses fail closed on corrupt selected rates and links and coordinate price reads with room writes. These protections do not cover all database writers or establish an immutable ledger.

The operational UI no longer presents a hard-coded Kenyan shilling label for room, front-desk, restaurant, inventory, expense or audit amounts. Current input/rate labels use the authenticated hotel's setting at page load; historical folio, payment, POS and audit amounts are explicitly unverified, without an invented denomination. This is a display correction only: a current setting is not historical currency evidence, rates and historical transactions may have different currencies, and no conversion is performed.

## Gates before production completion

1. **Accounting and currency:** Decide the accounting treatment and ownership of historical balances, credits, reversals and closed-folio corrections; establish trustworthy transaction-level currency provenance and mixed-currency handling. Warnings cannot make an aggregate financially comparable.
2. **Database and migrations:** Independently review the existing migration ledger/effects and additive proposals, approve the target schema and rollout, then rehearse against an authorized disposable restored schema. Read-only metadata inspection is documented below; no migration, adoption, or remote database write was performed by this work.
3. **All-writer invariants and security:** Independently review and enforce revision, locking, idempotency, capacity, tenant authorization and audit/retention across application, legacy, scripts, direct and external writers. The proposed revision and refund/correction routes remain default-off or uninstalled.
4. **Provider and refunds:** Establish the real provider account/tenant binding, captured payment currency and provenance, authenticated webhook/reconciliation, and a reviewed disbursement contract. Fake-provider tests and reversal records do not prove a payout.
5. **Release verification:** Test the approved deployed/migrated schema, actual auth and roles, browser and recovery journeys, realistic data volumes, provider sandbox and operational monitoring/escalation. Handwritten PostgreSQL fixtures, mocked auth and jsdom are useful evidence but cannot satisfy these gates.

## Connected database and branch compatibility — deployment stop

Read-only inspection of the connected Supabase project `hotel management saas Project` found a healthy PostgreSQL 17.11 database with the Prisma migration ledger and application tables. The Prisma ledger included the finished `20261117120000_subscription_lifecycle_and_invoices` migration, whose SHA-256 matches GitHub main commit `a2c2b0494b28de776ac7800643db90b230328308`. The migration, lifecycle states and invoices have now been incorporated into this branch; the release manifest matches all 34 migration files. This removes the previously identified missing-file incompatibility, **not** the deployment stop: ledger checksum agreement does not prove the schema effects, data correctness, or financial safety. The effect registry explicitly marks migration 34 incomplete and unreviewed. No application records were read and no database writes or migrations were performed during inspection. Do not deploy or adopt migrations until the gates above are satisfied.

### Startup guard

`npm start` now checks the configured database identity, release manifest and Prisma ledger before starting Next.js. It refuses missing, unfinished, duplicate, mismatched or unknown applied migrations and fails closed when it cannot read the ledger. The formerly unknown subscription migration is now in the manifest, but the gate has not been tested against the connected database and must not be interpreted as permission to deploy. Deployment images must include the migration files, release manifest and scripts, and the application database role needs read access to the Prisma ledger. This gate is not a schema-effects audit or production approval. Direct `next start`, custom servers and other launch paths bypass the npm hook and must enforce an equivalent check. It is not a protection against later schema changes after startup.

## Latest verification

Subscription bootstrap now applies the existing KES/USD billing-schedule mapping before storing both the list amount and its currency, rather than labelling a KES amount as EUR or another operational currency. Billing usage/quotes refuse unsupported historical subscription currencies instead of relabelling them. Manual activation refuses unsupported currency or unknown/newer lifecycle states before writes; platform lifecycle changes also refuse unknown states and plan/interval price changes refuse unsupported billing currencies. Five selected suites/121 tests passed using database and auth doubles, and TypeScript and targeted lint passed. The earlier Next build used a placeholder database URL. No real payment, provider or database was exercised. This does not reconcile historical records or prove all writers are guarded.

The broad currency/provenance UI change passed 35 explicitly selected frontend and page suites, 254 tests, including USD display, historical uncertainty, recovery regressions and tenant-context plumbing. Node 24 TypeScript, targeted ESLint and `git diff --check` passed. These are jsdom/mocked page tests, not real browser or database evidence. Earlier native-fixture evidence and limitations are recorded in `docs/product-implementation-register.md` and `proposals/financial-engine/independent-review-package.md`.

### Mainline integration evidence (not release approval)

The mainline subscription migration and lifecycle code are integrated, including `RESTRICTED` and `READ_ONLY` access handling and paid invoice creation in the manual activation transaction. Invoice issuance locks the hotel and subscription before reading terms, rejects unsupported currency and overflowing amounts, and writes its audit in the same transaction. Invoice voiding locks the selected invoice. These are participating-writer safeguards, not database-wide invariants; direct writers and tenant consistency remain to be reviewed. Invoice numbering fails closed when the four-digit yearly sequence is exhausted.

The manifest and LF checks passed for 34 migrations; registry entry 34 is deliberately incomplete, not independent review. Node 24 TypeScript, full lint (two existing warnings), production dependency audit, and a Next production build passed. The build used a placeholder loopback URL and `/bin/true` engine overrides solely for generation; it does not establish that the native Prisma runtime or database works. A selected run of 46 mocked/unit/frontend suites passed 405 tests. These results are not real-provider, real-auth/browser, migrated-schema or all-writer verification. The connected database was not modified.
