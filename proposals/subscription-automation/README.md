# Subscription notification outbox — review-only candidate

This is not installed, integrated, or a release-ready migration. `outbox.candidate.sql` was applied only to an isolated in-memory PGlite fixture with handwritten parent tables. It has not been checked on the deployed schema, exercised by native Prisma, or reviewed for production locking, privileges, migrations, all-writer behavior or retention. Do not apply it to any shared database.

## Design intent

- Each logical event is unique per subscription, event key and recipient kind; event keys must encode the authoritative subscription period, event type and reminder offset or the verified paid invoice identity, not only the hotel or calendar day.
- Composite foreign key binds each event to the actual subscription and hotel. Index creation on an existing production table needs preflight and an approved rollout/lock plan.
- Worker claims must be atomically serialized with transaction locks, unique claim tokens, bounded batches and tenant-scoped predicates. A stale claim must become UNKNOWN, not silently retried, because the provider might have accepted a request before the worker crashed. Provider idempotency retention is finite; an uncertain send cannot be retried forever without duplicate risk.
- Before dispatch, check current subscription period/status, recipient validity and payment state. Cancel stale events after an extension or renewal. Define a clear race policy for a renewal that commits immediately after the final check; no database lock can atomically combine a remote email delivery and a database transaction.
- A provider's acceptance is not proof of delivery. Never treat a timeout, malformed success, provider 5xx or idempotency conflict as a confirmed rejection. Provide explicit reconciliation and audit of UNKNOWN states.
- Owner and platform recipients require independently approved current addresses; do not store secrets or copied guest data in event metadata. Review privacy, retention, user deactivation, owner changes and hotel deletion policies.
- Payment confirmations must be produced from a verified manual activation/invoice transaction or a future independently verified gateway event, never from a claimed transfer. Persist the event atomically with the payment where possible. Do not add automated payment functionality by implication.
- A local scheduler is for testing only and must be explicitly started and stopped; it cannot deliver on schedule while the machine is off. Production needs a separately managed always-on worker. An outbox alone does not implement a scheduler.

## Open work

Author a reviewed migration and rollout/preflight; implement state creation, locking, event recovery, non-PII logs and provider reconciliation; test native database races, crash and lost-response recovery, cancelled and reactivated hotels, plan or owner changes, stale reminder suppression, multi-process operation, access-role isolation, restart and expiry boundaries; connect a verified Resend domain and a confirmed administrator email. No real emails or connected-database writes have been performed. The currently prepared primitive is not wired into the app.

## Claim operation prototype

`outbox-operations.ts` demonstrates atomic due-event claim (`FOR UPDATE SKIP LOCKED`), token-bound completion, and quarantine of expired claims as UNKNOWN. A PGlite in-memory test covers sequential claim, stale token rejection, crash quarantine and accepted outcome. This does not establish native PostgreSQL concurrency, provider delivery, stale-event revalidation, safe lease durations or crash recovery after actual external calls. No scheduler calls it, and no production deployment is authorized.
