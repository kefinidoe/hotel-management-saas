# Subscription lifecycle automation — implementation status

The owner selected a five-day paid grace period, Resend for transactional email, and a computer-based scheduler for testing. These changes are not a completed or deployed automation system.

## Implemented in this work

- Paid operational grace defaults to five 24-hour days; `SUBSCRIPTION_PAID_GRACE_DAYS` is an optional server-only integer from 0 to 14. Invalid configuration fails rather than silently choosing a grace period. It is read on process startup, so restart every app instance after changing it. The change applies to existing paid subscriptions too. The existing later escalation thresholds remain unchanged.
- `lib/subscription-reminder-plan.ts` calculates 7, 3, 1 and expiry-time trial reminders, and 7, 3 and 1 day paid reminders, relative to the exact expiry instant. This is a pure planner, not a running job.
- `lib/subscription-email/resend.ts` contains a server-only, default-disabled transport primitive. It is not connected to subscription events, a scheduler, environment configuration, or an outbox. Provider acceptance is not guaranteed delivery. Network uncertainty is not treated as success.

## Existing behavior and limitations

- Onboarding creates a 30-day trial subscription. Expiry is evaluated on access; `TRIAL_EXPIRED` is an effective state, not a stored enum value. No worker persists the transition.
- An administrator can record a manual payment and activate/renew with an invoice and audit record. A reference entered in the app is not independent verification of a bank transfer. No real payment gateway is integrated.
- The current lifecycle does not delete hotel records upon expiry. The five-day grace policy changes access on reads without modifying existing records.

## Before enabling automation

- Design and review a durable, tenant-scoped event/outbox and idempotency scheme for reminders, expiry notices and payment confirmations, including processing missed events, renewal/extension races, retries, provider idempotency expiration, delivery outcomes, data retention and auditability. New persistence needs separate schema review and deployment approval; no migration was created or applied here.
- Implement a secure scheduler/worker and prove concurrency, restart, downtime and no-duplicate behavior on a disposable database. A local computer is suitable only for testing: jobs stop when it is asleep or off. Production needs an always-on scheduler.
- Configure Resend with an owner-approved verified sending domain, server-side secret, approved administrator recipient, and verified hotel owner contact. Do not put secrets in client code or Git. No credentials are configured or required for the present tests.
- Send and verify trial reminders, trial and paid expiry notices to owner and administrator, renewal reminders, and payment confirmations. Design an approved privacy policy and avoid emailing sensitive hotel details unnecessarily.
- Recheck current subscription state and expiry immediately before delivery; coordinate payment verification and renewal safely. Confirm timezone, missed-reminder and grace policy with owner before activation.
- Run authenticated, database-backed end-to-end tests with disposable test hotels and a provider sandbox/test domain. Do not target live hotels for experiments.

## Manual-payment connection (default off)

`activateManualSubscription` now calls `queueManualPaymentNotice` inside its existing payment transaction. The call is a no-op unless `SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED=true`; with the flag enabled, a failed insert fails the transaction rather than silently dropping the notice. This does not validate a bank transfer, start a worker or send mail. The required outbox table exists only as a review candidate, not an installed migration. Never enable the flag on a shared database. Queue helper unit tests and existing route tests passed with mocked dependencies; an actual migrated-schema/native transactional test and scheduler/provider integration remain outstanding.

## Integration in this working tree (not deployed)

A first runnable worker is at `scripts/subscription-scheduler.ts`, launched explicitly with `npm run subscription:scheduler`. It never runs as part of the web server. It refuses to start unless the outbox switch is enabled; it scans authoritative subscriptions and creates deduplicated scheduled events. With `SUBSCRIPTION_EMAIL_ENABLED=false`, it does not claim or send pending messages. When delivery is enabled, it requires an administrator address and sender configuration, re-reads tenant/owner and invoice state, quarantines ambiguous owner and uncertain provider outcomes, and prevents automatic resending of stale claims. Only exactly one active owner is currently supported; zero or multiple owners require manual review. The owner address is not independently verified by this worker. Do not enable delivery before reviewing this policy.

Migration `20261130120000_subscription_notification_outbox` and its Prisma representation are present in the working tree. The exact migration passed an isolated PGlite integration test with synthetic parent tables. The CI native PostgreSQL 17 disposable rehearsal also passed concurrent claims, restart and expiry, and the full Linux CI applied the full migration chain to a fresh fictional database. These are not a restore of the current shared database, nor a review of the deployed migration ledger, runtime permissions, locking or retention. The shared database has older pending migrations: do not run `prisma migrate deploy`, turn on the outbox, or start this scheduler against it until those prerequisites and the migration have been independently reviewed and rehearsed. The migration's restrictive FK intentionally preserves notification records but affects hotel deletion. Prisma cannot express its partial index and CHECK constraints; future schema changes must retain them.

Recovery: a stale claim is marked UNKNOWN because a send may have succeeded. UNKNOWN entries require an authorized operator to reconcile against provider evidence; there is not yet an operator interface or audited reconciliation workflow. Concurrent single-event claims passed the isolated native PostgreSQL rehearsal; broader multi-process recovery and actual provider outcomes remain unverified, and renewal can race a provider request after the last state check. Tests use mock delivery and fictional addresses, not real provider or real database. A stopped local computer cannot run the worker; production needs supervised always-on hosting.

## Owner backup rehearsal

The owner-supplied backup (SHA-256 `202dd8662d7ba834eccf216ac02bea87643279422d707ed8e54791095eb841a2`) was restored to a loopback-only disposable PostgreSQL 17.11 database. All 47 application tables in the archive restored, and the restored schema matched the existing `saas_current` checkpoint. Raw SQL migrations 35–47 each completed on that isolated copy. The selected hotel, subscription and audit row counts were unchanged, and 79 scoped database-integrity checks passed. With delivery disabled, the integrated scanner queued 25 outbox records for five eligible subscriptions; a repeat queued none, sent nothing, and the test transaction was rolled back. This does not test real delivery or confirm the live application's runtime role. This rehearsal executed raw SQL, not Prisma ledger deployment; the finance release checker therefore remains BLOCKED on the incomplete ledger and on independent migration review, historical reconciliation, all-writer authorization and deployed environment evidence. Do not apply the migrations or bypass the startup gate based on this test alone. The test did not modify the live database.

Manual bank/M-Pesa recording now requires an explicit administrator attestation in the UI and API, and the audit/payment metadata marks it as `ADMIN_ATTESTED`. This is not independent automated bank verification and does not prove the funds were received. The administrator must check the provider record before accepting the attestation.

## Connected migration-ledger discrepancy

A read-only check of the connected project found 34 completed, distinct migrations and no unfinished migrations. An aggregate fingerprint comparison isolated one historical checksum mismatch: `20261008123000_multi_tenant_saas_init` is recorded as `6badbe313401501aeab622f7082f4182a0313c5149a02757a7afd166f533eccc`, whereas the repository's LF bytes hash to `1699ad5263e6870210b92292bfde03aa10fb173f3ca4d39a59036a00f602663a`. Converting the repository bytes from LF to CRLF produces the exact recorded hash, providing evidence of a Windows line-ending mismatch rather than proof of a schema mismatch. The other 33 completed entries match the release manifest in aggregate, grouped by date. There are still 13 unapplied migrations. No ledger, schema, or application data was changed. The checksum mismatch needs a separately reviewed, narrowly scoped repair procedure and a fresh preflight; silently rewriting ledger history or relaxing startup checks would be unsafe. The effect of the historical migration also remains subject to the existing schema review.
