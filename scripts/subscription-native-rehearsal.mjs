// Only runs against the disposable CI PostgreSQL service. Never targets app data.
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { claimDueEvent, finishClaim, quarantineStaleClaims } from '../proposals/subscription-automation/outbox-operations.ts';
import { subscriptionSchedulerTick } from '../lib/subscription-email/scheduler.ts';

const url = new URL(process.env.SUBSCRIPTION_DISPOSABLE_DATABASE_URL || 'invalid:');
if (url.hostname !== '127.0.0.1' || url.port !== '55439' || url.pathname !== '/subscription_ci_disposable') throw new Error('Refusing non-disposable PostgreSQL target');
const pool = new pg.Pool({ connectionString: url.toString(), max: 12 });
const db = { async query(sql, params = []) { return pool.query(sql, params); } };
try {
  // Refuse to operate on a pre-existing database/schema instead of dropping it.
  const tables = await pool.query(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'`);
  assert.equal(tables.rows[0].n, 0, 'database must be freshly created');
  await pool.query(`CREATE TABLE "Hotel" ("id" text primary key, "name" text not null, "status" text not null);
    CREATE TABLE "Subscription" ("id" text primary key, "hotelId" text not null, "status" text not null, "trialEndsAt" timestamp, "currentPeriodEndsAt" timestamp);
    CREATE TABLE "User" ("id" text primary key, "email" text not null, "isActive" boolean not null);
    CREATE TABLE "HotelMembership" ("id" text primary key, "hotelId" text not null, "userId" text not null, "role" text not null, "status" text not null);
    CREATE TABLE "SubscriptionInvoice" ("id" text primary key, "hotelId" text not null, "subscriptionId" text not null, "status" text not null, "paidAt" timestamp);
    INSERT INTO "Hotel" VALUES ('h','Fictional','ACTIVE');
    INSERT INTO "Subscription" VALUES ('s','h','TRIALING','2027-01-31 12:00:00',null);
    INSERT INTO "User" VALUES ('u','owner@example.invalid',true);
    INSERT INTO "HotelMembership" VALUES ('m','h','u','HOTEL_OWNER','ACTIVE');`);
  // Simulate permissive hosted-platform defaults; migration must remove API access.
  await pool.query(`CREATE ROLE anon; CREATE ROLE authenticated; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated`);
  await pool.query(await readFile('prisma/migrations/20261130120000_subscription_notification_outbox/migration.sql', 'utf8'));
  const security = await pool.query(`SELECT c.relrowsecurity AS rls, has_table_privilege('anon', c.oid, 'SELECT') AS anon_read, has_table_privilege('authenticated', c.oid, 'INSERT') AS authenticated_write FROM pg_class c WHERE c.oid='"SubscriptionNotificationOutbox"'::regclass`);
  assert.deepEqual(security.rows[0], { rls: true, anon_read: false, authenticated_write: false });
  const now = new Date('2027-01-24T12:00:00Z');
  let sends = 0;
  const send = async () => { sends++; return { status: 'accepted', providerId: 'mock-accepted' }; };
  const first = await subscriptionSchedulerTick(db, { now, deliveryEnabled: false, send });
  assert.equal(first.queued, 5); assert.equal(sends, 0);
  const claims = await Promise.all(Array.from({ length: 10 }, (_, i) => claimDueEvent(db, `token-${i}`, now)));
  const claimed = claims.filter(Boolean);
  assert.equal(claimed.length, 1, 'one due event must have one claimant across concurrent workers');
  assert.equal(await finishClaim(db, claimed[0].id, 'wrong-token', 'ACCEPTED', 'wrong'), false);
  assert.equal(await finishClaim(db, claimed[0].id, claimed[0].claimToken, 'ACCEPTED', 'mock-accepted'), true);
  const restart = await subscriptionSchedulerTick(db, { now, deliveryEnabled: true, adminEmail: 'admin@example.invalid', send });
  assert.equal(restart.queued, 0); assert.deepEqual(restart.results, []); assert.equal(sends, 0);
  const expiry = await subscriptionSchedulerTick(db, { now: new Date('2027-01-31T12:00:00Z'), deliveryEnabled: true, adminEmail: 'admin@example.invalid', send });
  assert.equal(expiry.results.filter(x => x === 'accepted').length, 2);
  assert.equal(expiry.results.filter(x => x === 'cancelled').length, 2);
  assert.equal(sends, 2);
  const claim = await pool.query(`INSERT INTO "SubscriptionNotificationOutbox" (id,"hotelId","subscriptionId","eventKey","eventType","recipientKind","periodEnd","scheduledAt",state,"claimToken","claimedAt") VALUES ('crash','h','s','crash','TRIAL_REMINDER','OWNER','2027-01-31','2027-01-01','CLAIMED','stale','2027-01-01')`);
  assert.equal(claim.rowCount, 1);
  assert.equal(await quarantineStaleClaims(db, now), 1);
  assert.equal((await pool.query(`SELECT state FROM "SubscriptionNotificationOutbox" WHERE id='crash'`)).rows[0].state, 'UNKNOWN');
  console.log('PASS: native PostgreSQL migration, concurrent claims, duplicate prevention, expiry, and crash quarantine');
} finally { await pool.end(); }
