# Production deployment checklist

Prepared, **not executed**. Nothing in this document has been run against production, and it must not
be until the owner has completed acceptance testing and given explicit approval.

The test environment described in [OWNER-ACCEPTANCE-TESTING.md](OWNER-ACCEPTANCE-TESTING.md) is a
different database on a different host. It must never be pointed at production data, and production must
never be pointed at it.

---

## 0. Gate

| Gate | State | Evidence |
|---|---|---|
| Owner acceptance testing | **NOT STARTED** | this round hands the environment over |
| Genuine backup restored and integrity-checked | **BLOCKED** | `docs/handoff-production-verification.md` §1 |
| Native Prisma engine verified on the target | **BLOCKED** | `docs/handoff-production-verification.md` §2; `npm run native-engine:verify` |
| Owner's explicit written approval | **PENDING** | — |

Deployment may not proceed until every row above is PASS or an explicit, recorded owner waiver.

---

## 1. Environment variables

Set these on the production host (a secret manager, not a committed file). `.env.example` documents the
shape; none of the values belong in Git.

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | Pooled connection string for the application user |
| `DIRECT_URL` | yes | Direct (non-pooled) URL, used by migrations |
| `NEXTAUTH_SECRET` | yes | 32+ random bytes. Rotating it signs everybody out |
| `NEXTAUTH_URL` | yes | Exact public origin, `https://…`, no trailing slash. The CSRF guard compares against it |
| `SAAS_ALLOW_REQUEST_HOST_ORIGIN` | **never in production** | Leave unset. It exists for hosted previews whose URL differs from `NEXTAUTH_URL`; setting it makes the guard trust the request's own `Host` as the origin |
| `SAAS_ENVIRONMENT` | yes | `saas` in production (`local` only for the demo seeder) |
| `SAAS_DATABASE_IDENTIFIER` | yes | For remote Supabase URLs, the exact 20-character lowercase project reference (from `db.<ref>.supabase.co` or `postgres.<ref>`) — **never** `postgres` |
| `NODE_ENV` | yes | `production` |
| `SAAS_ALLOW_LOCAL_DEMO_SEED` | **must be unset** | The demo seeder refuses to run without `SAAS_ENVIRONMENT=local` as well |
| `ALLOW_PUBLIC_REGISTRATION` | `false` (default) | Server-only pilot gate on `POST /api/auth/register`. Keep `false` or unset during the client pilot so only invited staff or operator-provisioned accounts can sign in; set to `true` only when intentionally opening public sign-ups |
| `TRUSTED_IP_HEADER` | operator action | Single-IP header strictly overwritten by the deployment host (never a client-controlled or proxy-appended `x-forwarded-for`). Leave empty until verified on staging; see §4 |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Public Supabase project URL for hotel logo storage URLs |
| `SUPABASE_SERVICE_ROLE_KEY` | yes (server-only) | Privileged key for server-side logo uploads to Supabase Storage. **Never** prefix with `NEXT_PUBLIC_` |
| `RESEND_API_KEY` | yes (for email) | Resend API key for demo requests, password resets, and subscription emails |
| `AUTH_EMAIL_FROM` | yes (for email) | Verified sender address for password reset / security emails |
| `SUBSCRIPTION_EMAIL_FROM` | yes (for email) | Verified sender address for demo requests and subscription notices |
| `SUBSCRIPTION_ADMIN_EMAIL` | yes | Operator inbox for subscription alerts (and fallback for demo leads) |
| `DEMO_REQUEST_EMAIL` | optional | Dedicated inbox for landing-page Request a Demo leads |
| `CRON_SECRET` | yes (if cron enabled) | Bearer secret (>= 16 chars) authenticating `/api/cron/subscription-notifications` |
| `SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED` | `false` (default) | Enable only after verifying the outbox migration and `CRON_SECRET` |
| `SUBSCRIPTION_EMAIL_ENABLED` | `false` (default) | Requires `SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED=true`, `RESEND_API_KEY`, `SUBSCRIPTION_EMAIL_FROM`, and `SUBSCRIPTION_ADMIN_EMAIL` |
| `NOTIFICATION_RECEIPTS_ENABLED` | `true` (default) | Set to `false` only for emergency rollback of per-user broadcast read receipts |
| `FINANCIAL_REVISIONS_ENABLED` | `false` (default) | Keep disabled pending independent all-writer review |
| `SUBSCRIPTION_PAID_GRACE_DAYS` | `5` (default) | Paid subscription grace period in days (0–14) |

Start-up fails closed when the guard variables are missing or disagree — that is intended, not a bug to
work around. `scripts/db-safety-guard` refuses to connect when `SAAS_ENVIRONMENT` and the URL disagree.

## 2. Database

1. Provision PostgreSQL 15+ (the project targets 17). Enable automated daily backups with point-in-time
   recovery **before** the first migration.
2. Create a dedicated role for the app with `CONNECT`, `USAGE` and DML rights on the application schema —
   not a superuser, and not the migration role.
3. Create a separate migration role for `prisma migrate deploy`.
4. Run `npm run migration:manifest` — it must report that the release manifest matches the 49 migration
   files shipped in the build (including `20261220120000_enable_rls_all_tables`).
5. Apply migrations with `npx prisma migrate deploy` (never `migrate dev`, never `db push`).
6. Confirm the ledger: `npm run migration:checkpoints` and `node scripts/target-check.mjs --url "$DIRECT_URL"`
   must both pass, and the checkpoint must read `saas_current`.
7. For a database that already holds the Axis schema but no ledger, use `npm run migration:adopt`
   (dry run first) — [migration-strategy.md](migration-strategy.md) §4.2.
8. Seat the checkpoint: `npm run migration:verify-engine` must pass on the production host.

**Database safety guard contract.** Every database entry point (`lib/prisma.ts` and the maintenance
scripts) calls `assertDatabaseSafety()` with **no arguments**, which reads `SAAS_ENVIRONMENT`,
`SAAS_DATABASE_IDENTIFIER`, `DATABASE_URL` and `DIRECT_URL` from the process environment and fails
closed unless it can prove the target is the approved SaaS database. Passing a config object —
`assertDatabaseSafety({ saasEnvironment, saasDatabaseIdentifier, databaseUrl, directUrl })`, used by
tests and target-aware tooling — switches the guard to fully explicit mode: a key that is absent or
`undefined` means "this input is missing" and throws; it is never filled in from `process.env`. The
two modes are exclusive on purpose, so an explicit "missing" can never be satisfied by an unrelated
ambient variable. An empty check must fail on every machine, whatever the developer's shell holds.

## 3. Prisma engine

**Runtime.** Build and run on **Node.js 24** (`.nvmrc` = `24`, `package.json` `engines.node` =
`>=24.0.0`, CI installs 24 on Ubuntu and Windows). Do not let the build image or the platform drift
to another major: the Prisma engine is loaded into the running Node ABI, and
`npm run native-engine:verify` must be re-run on whichever major actually serves traffic. If the
platform selects Node from `engines.node`, this field is what it will honour.

The client must run on the **native** engine:

* `prisma generate` (or `npm ci` without `--ignore-scripts`) must be able to reach `binaries.prisma.sh`;
* the installed `libquery_engine-debian-openssl-3.0.x.so.node` must match
  `077e86821d96c3225ec75c4e2172822f8969cd4f720942f944bc853ea1b77f9f` (see `scripts/prisma-engine-pins.mjs`);
* `npm run native-engine:verify -- --json` must print `PASS` **on the deployed image** — it checks the
  digest, loads the library into the running Node major, asserts `engineType: "library"`, runs a query
  and a rolled-back write.

A WASM build (the local test aid) must never be deployed. If the verifier reports `BLOCKED`, the
deployment is blocked.

## 4. Authentication

* Same-origin protection: `lib/request-origin.ts` accepts a request only when `Origin` matches
  `NEXTAUTH_URL`, or when `Sec-Fetch-Site: same-origin`, or (only when both are absent) the `Host`
  header is the configured host. Set `NEXTAUTH_URL` to the real public origin or writes will be refused.
* Session cookies: `httpOnly`, `secure` in production, `sameSite=lax`, 12-hour JWT lifetime with hourly
  refresh. Confirm the cookie is issued with the `__Secure-` prefix over HTTPS.
* Behind a proxy or CDN, forward `Host`, `X-Forwarded-Proto` and `X-Forwarded-For`, and do not strip
  `Origin` or `Sec-Fetch-*`.
* **Registration gate & CSRF:** `POST /api/auth/register` enforces `isSameOriginRequest` and returns
  `403 REGISTRATION_DISABLED` unless `ALLOW_PUBLIC_REGISTRATION=true`. Keep it disabled during the pilot.
* **PostgreSQL-backed rate limiting:** Auth routes and `POST /api/demo-request` store rate counters in
  `AuthRateLimitBucket` (failing closed with `503` if the store is unavailable). Add edge rate limiting
  in front of `/api/auth/*` and `/api/demo-request` as defense in depth.
* **Operator action — verify `TRUSTED_IP_HEADER` on the live host (Vercel) before enabling it:**
  `lib/client-ip.ts` ignores `x-forwarded-for` by default and rejects multi-IP lists, ports, zone IDs,
  and malformed values. When `TRUSTED_IP_HEADER` is unset, account/email buckets remain enforced in
  PostgreSQL while per-IP buckets are disabled rather than trusting spoofed headers (so attackers cannot
  rotate `x-forwarded-for` to evade account limits, and NAT users do not share an `unknown` IP bucket).
  On a live staging deployment on Vercel:
  1. Send a request containing spoofed `x-forwarded-for: 198.51.100.99`, `x-real-ip: 198.51.100.98`,
     and `x-vercel-forwarded-for: 198.51.100.97` to a temporary diagnostic echo (or inspect edge logs)
     and confirm which single-IP header Vercel unconditionally overwrites with your real client IP.
  2. Confirm that the overwritten header contains exactly one IPv4 or IPv6 address (never a list).
  3. Set `TRUSTED_IP_HEADER` to that exact lowercase header name only after confirming steps 1–2 on
     the actual Vercel project/edge chain. Do **not** set `TRUSTED_IP_HEADER=x-forwarded-for` if any
     proxy appends to it. Also enable Vercel Firewall / edge rate limiting on `/api/auth/*` and
     `/api/demo-request` as defense in depth.
* Platform super-admin accounts must not be shared with hotel staff.

## 5. Domain, TLS, transport

* HTTPS only; redirect HTTP with HSTS. `next.config.js` emits `Strict-Transport-Security: max-age=31536000` (add `includeSubDomains` only after confirming every subdomain serves HTTPS).
* One canonical hostname in `NEXTAUTH_URL`. Extra hostnames (www, an old domain) must 301 to it, or
  writes will be rejected as cross-origin — by design.
* Security headers at the edge and in `next.config.js`: `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (the app never needs to
  be framed), and a CSP that omits `'unsafe-eval'` in production builds (`'unsafe-eval'` is kept only
  in non-production dev mode for React Refresh).

## 6. Subscription and billing configuration

* Plans and room bands come from `lib/plans.ts`; prices are per `billingInterval`. Confirm the amounts
  and room limits for each plan with the owner **before** the first live subscription is created.
* Trials: `Subscription.trialEndsAt` is authoritative. A hotel past its trial without an active
  subscription is limited to billing recovery (`/dashboard/subscription`).
* Suspension blocks operational writes and keeps data intact; reactivation restores access without a
  migration.
* Invoices/receipts are folio-based today (folio + items + payments). If the owner needs sequential
  invoice numbers for tax, that is a product change to schedule, not a configuration switch.

## 7. Backups and restore

1. **What to back up:** the full application PostgreSQL database (all 51 tables in `public`, including the
   3 SQL-only folio tables `FolioAdjustment`, `FolioCorrectionCapacity`, and `FolioFinancialMode`, plus
   `_prisma_migrations`). **Out of scope of `pg_dump`:** Supabase Storage objects (`hotel-logos` bucket),
   environment secrets, and Supabase dashboard configuration — export and inventory those separately.
2. **Primary + off-host copies:** enable Supabase automated daily backups and point-in-time recovery
   (PITR, paid plan if required). In addition, take off-host encrypted logical backups via
   `node scripts/backup-db.mjs --keep 60 --out <encrypted-volume-path>` (custom-format `pg_dump`,
   archive verified, requires `SAAS_ENVIRONMENT=saas` and matching `SAAS_DATABASE_IDENTIFIER`).
3. **Encryption, checksum & retention:** store off-host dumps in an encrypted volume/bucket outside
   the database host (e.g. SSE-KMS object storage or age/GPG-encrypted archive; never in Git). Record
   each archive's SHA-256 digest at creation (`sha256sum <file>` / `Get-FileHash`). Recommended pilot
   retention: 30–60 daily dumps off-host plus weekly snapshots for 90 days (confirm with owner).
4. **Restore into an isolated database (never production):**
   * Inspect TOC first: `node scripts/restore-rehearsal.mjs --dump <path> --toc --json`
   * Rehearse restore & ledger verification (creates and drops its own scratch database unless `--keep`):
     `node scripts/restore-rehearsal.mjs --dump <path> --expect-sha256 <sha256> --base-url postgresql://…/postgres --json`
     (Add `--allow-remote-target` only for a dedicated disposable remote scratch server.)
   * For a persistent restore into a new empty target (recovery cutover), use
     `node scripts/restore-db.mjs --file <path> --target "postgresql://…" --confirm-target "user@host:5432/db"`.
   * Verify integrity in a read-only session: `npm run db:integrity -- --json` (note: `EXPECTED_TABLES`
     covers the 48 Prisma model tables; verify the 3 SQL-only tables `FolioAdjustment`,
     `FolioCorrectionCapacity`, and `FolioFinancialMode` separately via `npm run migration:checkpoints`
     and schema inspection).
5. **Evidence & safety:** archive TOC, restore-rehearsal JSON, and integrity JSON under
   `docs/evidence/restore/` (no credentials or row dumps). Never restore over production without taking
   a fresh backup first.

## 8. Monitoring and error logging

| Signal | Check / Source | Alert threshold | Action |
|---|---|---|---|
| App & DB health | `GET /api/health` (3 s DB probe; returns `200` ok or `503` degraded) | 2 consecutive non-200 responses | Check Supabase status, pooler URL, and DB connections |
| Public login page | `GET /login` every 1–5 min | 2 consecutive failures or >5 s latency | Inspect host deployment and edge logs |
| Error rate (5xx) | Platform/edge logs & stdout (`prisma:error`, `Failed to write audit log entry`, `Failed to write notification`, `RATE_LIMIT_UNAVAILABLE`) | Sustained 5xx spike or repeated `503 RATE_LIMIT_UNAVAILABLE` | Inspect DB availability, pool exhaustion, and latest release |
| Cron job | `GET /api/cron/subscription-notifications` (`vercel.json`: daily `0 5 * * *` UTC, requires `Authorization: Bearer $CRON_SECRET`) | Non-200 response or missed daily run when outbox enabled | Check `SUBSCRIPTION_SCHEDULER_FAILED`, `CRON_SECRET`, and `EMAIL_CONFIG_INCOMPLETE` |
| Database health | Supabase dashboard (connection count, pooler saturation, CPU, disk, slow queries >1 s) | >80% pool/CPU or disk threshold | Tune pooler/indexes before adding more pilot hotels |
| Email delivery | Resend dashboard (bounces, complaints, 4xx rejections) + logs (`Demo request email delivery failed`, `Password reset email dispatch did not confirm acceptance`) | Bounce spike or 4xx auth/domain rejection | Verify custom sender domain (SPF/DKIM/DMARC); do not rely on `resend.dev` in production |
| TLS certificate | External uptime monitor / host TLS panel | <30 days to expiry | Confirm automated renewal |
| Business health | Subscription console & payment activity | Checked-in hotel with 0 payments for 7 days | Human follow-up |

Alerts go to a channel the operator actively monitors. Log retention: 30 days minimum, 90 preferred.
Run `npm run release:preflight` (and `--connect` once target DB is configured) before cutover; it redacts all secrets.

## 9. Rollback

1. Keep the previous release build and its environment snapshot until the new one has been healthy for
   48 hours.
2. **Migrations are forward-only.** None of the 49 migrations can be reversed safely; rolling back code
   past a migration that changed a constraint requires a restore, so plan migrations separately from
   releases when possible.
3. Code rollback: redeploy the previous image, restoring its environment variables. The database stays
   as-is; the previous code must therefore tolerate the newer schema (additive changes only — the current
   chain satisfies this).
4. Data rollback: restore from the pre-deployment backup into a **new** database, verify with
   `npm run db:integrity`, then repoint `DATABASE_URL` after approval.
5. Record every rollback in the same place incidents are recorded, with the times and the backup used.

## 10. Security review before go-live

| Check | How |
|---|---|
| No secrets in Git | `git log -p -- .env* | grep -i secret` returns nothing; `.env*` is ignored except `.env.example` |
| Demo seed cannot reach production | `assertLocalDemoSeedTarget` requires `SAAS_ENVIRONMENT=local` + a `hotel_saas_demo_*` database on loopback |
| Tenant isolation | 37 browser workflow steps (`scripts/browser-e2e.mjs`) and the tenant-isolation test suite; re-run against the release candidate |
| Role enforcement | Every API route checks a role group; `/dashboard` pages re-check server-side |
| Password storage | bcrypt, cost 10, no plaintext anywhere; the audit log never records passwords |
| Session fixation | NextAuth JWT with a signed, httpOnly cookie; sign-out clears it |
| CSRF | same-origin guard on state-changing routes; NextAuth CSRF token on auth routes |
| Rate limiting | PostgreSQL-backed (`AuthRateLimitBucket`) on auth routes and `/api/demo-request`; fails closed with `503`. Verify `TRUSTED_IP_HEADER` on the live host and keep edge limits enabled |
| Supabase Data API / RLS | **Operator action:** after deploying `20261220120000_enable_rls_all_tables`, confirm RLS is enabled on all 51 tables and `anon`/`authenticated` requests via the Supabase REST API are rejected |
| Dependency audit | `npm audit --omit=dev` reviewed; no critical advisories at release time |
| Backups encrypted | verified by restoring one into the isolated server |
| Least privilege | app role cannot `DROP`; migration role separate; super-admin accounts limited |

## 11. Go-live sequence

1. Owner approval recorded, with a date and a fresh backup timestamp.
2. Freeze schema changes; tag the release commit.
3. Take a fresh production backup and record its digest.
4. Deploy the build; run `npm run native-engine:verify` on the host.
5. Run `npx prisma migrate deploy`; confirm `npm run migration:checkpoints` and `target-check`.
6. Smoke test: sign in as a throwaway owner, create a hotel, add a room type and room, take a
   reservation, check in, take a payment, check out. Then delete the throwaway data with
   `npm run db:clean` (or the platform console) — never by hand in SQL.
7. Run `node scripts/e2e-smoke.mjs --base https://… --allow-remote` if the environment allows it, and
   `npm run test:browser -- --base https://…` against the deployed candidate.
8. Watch the dashboard and error log for 48 hours; keep the previous build deployable.
9. Confirm the live Axis Hotel system was never contacted: no command above defaults to its URL, and its
   credentials were never placed in this environment.

## 11a. Operator actions & staging verification (Supabase / Host)

The items below require live dashboard, hosting, or database credentials and **cannot** be completed by
code changes alone:

1. **Supabase Data API & RLS check (operator action):**
   * In Supabase (*Project Settings -> Data API / API Settings*), confirm whether the Data API is
     needed. Because the app uses server-side Prisma (and Storage only for `hotel-logos`), removing
     `public` from exposed schemas or disabling the Data API adds defense in depth.
   * **Prisma connection & role tradeoff:** `20261220120000_enable_rls_all_tables` enables RLS and
     revokes `PUBLIC`, `anon`, and `authenticated` on all remaining 50 tables (51/51 total with
     `SubscriptionNotificationOutbox`) with **zero permissive policies**. Server-side Prisma
     (`DATABASE_URL` transaction pooler port 6543 with `pgbouncer=true`, `DIRECT_URL` direct port 5432
     for migrations) continues to work only when connected as the **table owner or a `BYPASSRLS` role**
     (Supabase's default `postgres` role). Note that `scripts/release-preflight.mjs` flags
     `configured_db_role` as `FAIL` in `NODE_ENV=production` when `DATABASE_URL` uses `postgres` or
     `supabase_admin`. For the limited pilot, either record an explicit operator waiver keeping
     `postgres` strictly server-side, or complete a separate reviewed rollout of a non-owner role with
     explicit `GRANT`s and RLS policies (do **not** run `proposals/runtime-role*.sql` unreviewed on
     production).
   * **Repeatable staging verification (all 51 tables, never prints keys):**
     ```bash
     export SUPABASE_URL="https://<staging-ref>.supabase.co"
     export SUPABASE_ANON_KEY="<staging-anon-key>"
     node scripts/verify-supabase-anon-lockdown.mjs --json
     ```
     Performs non-destructive `GET`, `PATCH`, and `DELETE` probes against all 51 migrated tables
     (using real key columns for tables without `id`) and exits `0` only if every request returns
     `401`/`403` or `404 (PGRST106)`. On an isolated staging project only, optionally add
     `--probe-insert --confirm-staging` to verify anonymous `POST {}` is denied.
   * **Spot-check with curl (without printing the key):**
     ```bash
     curl -sS -o /dev/null -w "%{http_code}\n" \
       -H "apikey: $SUPABASE_ANON_KEY" -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
       "$SUPABASE_URL/rest/v1/Hotel?select=id&limit=1"
     # Expected: 401 or 403 (or 404 when public schema is not exposed)
     ```
2. **Backups & restore drill (operator action / paid plan if required):**
   * Confirm daily automated backups and point-in-time recovery (PITR) are enabled in Supabase (PITR
     and longer retention require a paid Supabase plan).
   * Run a manual restore into an **isolated** database (never production) and run
     `npm run db:integrity -- --json`. Archive the output under `docs/evidence/restore/`.
3. **Monitoring & uptime checks (operator action):**
   * Configure external uptime checks against `GET /api/health` (and `GET /login`) with alerting to
     an inbox/channel monitored by the operator.
   * Confirm scheduled cron hits `/api/cron/subscription-notifications` with `Authorization: Bearer $CRON_SECRET`
     when outbox notifications are enabled, and configure error-tracking/log-drain retention (30+ days).
4. **Staging verification checklist before inviting client hotels:**
   * **Anon-key denial:** confirm Supabase REST calls using the `anon` key cannot read or write any of
     the 51 application tables.
   * **Registration gate:** with `ALLOW_PUBLIC_REGISTRATION` unset or `false`, `POST /api/auth/register`
     returns `403 REGISTRATION_DISABLED`; a cross-origin request returns `403 CSRF_ORIGIN_INVALID`.
     (Note: `scripts/e2e-smoke.mjs` self-registers owners, so run it only against an isolated staging
     environment where `ALLOW_PUBLIC_REGISTRATION=true` is temporarily set, then turn it back to `false`.)
   * **Rate limits:** send repeated `POST /api/auth/callback/credentials` and `POST /api/demo-request`
     attempts (including varying spoofed `x-forwarded-for` headers) and verify `429` triggers with
     `Retry-After`; verify `503` if the rate-limit store is unreachable.
   * **Cross-hotel isolation:** sign in as two separate hotel owners and confirm Hotel A cannot view,
     modify, or switch into Hotel B's rooms, guests, reservations, folios, orders, payments, staff, or
     reports.
   * **CSP check:** inspect response headers on `/login` and `/dashboard` in production and confirm
     `Content-Security-Policy` omits `'unsafe-eval'` and the browser console shows zero CSP errors.

## 12. Post-deployment

* Re-run the restore rehearsal within a week of go-live, and then quarterly.
* Keep the demo environment separate and disposable; it holds invented data only.
* Rotate `NEXTAUTH_SECRET` only with a planned sign-out window.
* Review the audit trail monthly for staff changes, and the subscription console for hotels past their
  trial.
