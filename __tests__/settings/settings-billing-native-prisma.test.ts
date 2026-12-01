import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Local handwritten tables only; no migrations or real authentication.
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", userId: "user-a", role: "HOTEL_OWNER" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", () => ({ getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: state.role }), requireRole: (role: string) => role === "HOTEL_OWNER" ? null : Response.json({ error: "Forbidden" }, { status: 403 }), ROLE_GROUPS: { STAFF_ADMIN: ["HOTEL_OWNER"] } }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `settings_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let patch: typeof import("@/app/api/hotel/settings/route").PATCH;
const send = (body: object, headers: Record<string, string> = {}) => patch(new Request("http://localhost/api/hotel/settings", { method: "PATCH", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "HotelStatus" AS ENUM ('ACTIVE','TRIALING','SUSPENDED','CANCELLED')`,
    `CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING','ACTIVE','PAST_DUE','SUSPENDED','CANCELLED')`,
    `CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY','YEARLY')`,
    `CREATE TABLE "Hotel" (id text PRIMARY KEY,name text NOT NULL,slug text NOT NULL,email text,phone text,address text,currency text NOT NULL,timezone text NOT NULL,status "HotelStatus" NOT NULL,"updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "Subscription" (id text PRIMARY KEY,"hotelId" text UNIQUE NOT NULL,"planId" text NOT NULL,status "SubscriptionStatus" NOT NULL,"trialStartsAt" timestamp NOT NULL DEFAULT now(),"trialEndsAt" timestamp,"currentPeriodStartsAt" timestamp NOT NULL DEFAULT now(),"currentPeriodEndsAt" timestamp,"cancelAtPeriodEnd" boolean NOT NULL DEFAULT false,"canceledAt" timestamp,"suspendedAt" timestamp,"suspensionReason" text,"billingInterval" "BillingInterval" NOT NULL,amount numeric NOT NULL,currency text NOT NULL,metadata jsonb,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = db; patch = (await import("@/app/api/hotel/settings/route")).PATCH;
});
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel-a"; state.userId = "user-a"; state.role = "HOTEL_OWNER";
  await db.$executeRawUnsafe('TRUNCATE "Hotel", "Subscription", "AuditLog"');
  await db.$executeRawUnsafe(`INSERT INTO "Hotel" (id,name,slug,currency,timezone,status) VALUES ('hotel-a','Alpha','alpha','KES','UTC','ACTIVE'),('hotel-b','Secret','secret','KES','UTC','ACTIVE')`);
  await db.$executeRawUnsafe(`INSERT INTO "Subscription" (id,"hotelId","planId",status,"billingInterval",amount,currency) VALUES ('sub','hotel-a','BAND_1_10','ACTIVE','MONTHLY',1234.56,'KES')`);
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("settings and stored billing terms on native Prisma", () => {
  it("rolls back all edits and leaves no audit when an unapproved price would change billing", async () => {
    const response = await send({ name: "Changed", currency: "USD" });
    expect(response.status).toBe(409);
    const hotel = await db.hotel.findUniqueOrThrow({ where: { id: "hotel-a" }, select: { name: true, currency: true } });
    expect(hotel).toEqual({ name: "Alpha", currency: "KES" });
    const subscription = await db.subscription.findUniqueOrThrow({ where: { hotelId: "hotel-a" } });
    expect(subscription.currency).toBe("KES"); expect(subscription.amount.toString()).toBe("1234.56");
    expect(await db.auditLog.count()).toBe(0);
  });
  it("accepts an operational currency change that leaves billing unchanged and audits it", async () => {
    const response = await send({ name: "Changed", currency: "EUR" }, { "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": "user-a" });
    expect(response.status).toBe(200);
    expect((await db.subscription.findUniqueOrThrow({ where: { hotelId: "hotel-a" } })).currency).toBe("KES");
    expect((await db.hotel.findUniqueOrThrow({ where: { id: "hotel-a" }, select: { currency: true } })).currency).toBe("EUR");
    expect(await db.auditLog.count({ where: { hotelId: "hotel-a", action: "HOTEL_SETTINGS_UPDATED" } })).toBe(1);
  });
  it("rejects stale hotel or actor context and unauthorized roles before writing", async () => {
    expect((await send({ name: "Changed" }, { "x-expected-hotel-id": "hotel-b" })).status).toBe(409);
    expect((await send({ name: "Changed" }, { "x-expected-actor-id": "user-b" })).status).toBe(409);
    state.role = "RECEPTIONIST"; expect((await send({ name: "Changed" })).status).toBe(403);
    expect(await db.auditLog.count()).toBe(0);
    expect((await db.hotel.findUniqueOrThrow({ where: { id: "hotel-a" }, select: { name: true } })).name).toBe("Alpha");
  });
  it("rolls back an allowed edit when audit storage fails", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT reject_write CHECK (action <> 'HOTEL_SETTINGS_UPDATED')`);
    try { expect((await send({ currency: "EUR" })).status).toBe(500); expect((await db.hotel.findUniqueOrThrow({ where: { id: "hotel-a" }, select: { currency: true } })).currency).toBe("KES"); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT reject_write'); }
  });
});
