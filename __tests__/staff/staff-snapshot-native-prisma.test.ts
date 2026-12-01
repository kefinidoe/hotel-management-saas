import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", role: "HOTEL_OWNER" }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return state.db; } }));
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: "a" } }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/authz", async () => {
  const { NextResponse } = await import("next/server");
  return { getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: "owner", role: state.role }), requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { STAFF_VIEW: ["HOTEL_OWNER"] } };
});
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `staff_snapshot_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let getStaff: typeof import("@/app/api/staff/route").GET;
let getMemberships: typeof import("@/app/api/auth/memberships/route").GET;
let isPendingInvitationFor: typeof import("@/lib/invitations").isPendingInvitationFor;
let gate: null | { read: () => void; release: Promise<void> } = null;

beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try {
    const result = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`;
    if (path.resolve(result[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE','SUSPENDED','INVITED')`,
    `CREATE TYPE "HotelStatus" AS ENUM ('ACTIVE','TRIALING','SUSPENDED','CANCELLED')`,
    `CREATE TABLE "Hotel" (id text PRIMARY KEY,name text NOT NULL,slug text NOT NULL,status "HotelStatus" NOT NULL)`,
    `INSERT INTO "Hotel" VALUES ('hotel-a','Hotel A','alpha','ACTIVE'),('hotel-b','Hotel B','bravo','ACTIVE')`,
    `CREATE TYPE "HotelRole" AS ENUM ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER','RECEPTIONIST','ACCOUNTANT','CASHIER','WAITER','HOUSEKEEPER','TECHNICIAN')`,
    `CREATE TABLE "User" (id text PRIMARY KEY,name text NOT NULL,email text NOT NULL,phone text,"isActive" boolean NOT NULL,"lastLoginAt" timestamp,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "HotelMembership" (id text PRIMARY KEY,"hotelId" text NOT NULL,"userId" text NOT NULL,role "HotelRole" NOT NULL,department text,status "MembershipStatus" NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `INSERT INTO "User" (id,name,email,"isActive") VALUES ('a','Alice','a@example.test',true),('b','Foreign Person','b@example.test',true)`,
    `INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('ma','hotel-a','a','WAITER','SUSPENDED'),('mb','hotel-b','b','WAITER','SUSPENDED')`,
    `INSERT INTO "AuditLog" (id,"hotelId",action,entity,"entityId","createdAt") VALUES ('create-a','hotel-a','STAFF_INVITATION_CREATED','HOTEL_MEMBERSHIP','ma',now()-interval '1 minute'),('create-b','hotel-b','STAFF_INVITATION_CREATED','HOTEL_MEMBERSHIP','mb',now()-interval '1 minute')`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = { $transaction: (fn: any, options: any) => db.$transaction(async tx => fn(new Proxy(tx, {
    get(target, prop, receiver) {
      if (prop !== "hotelMembership") return Reflect.get(target, prop, receiver);
      return new Proxy(target.hotelMembership, { get(model, key, modelReceiver) {
        if (key !== "findMany") return Reflect.get(model, key, modelReceiver);
        return async (args: any) => { const rows = await model.findMany(args); if (gate) { gate.read(); await gate.release; } return rows; };
      } });
    },
  })), options) };
  vi.stubEnv("DATABASE_URL", "postgresql://test-role@db.example.test:5432/hms_recovery");
  getStaff = (await import("@/app/api/staff/route")).GET;
  getMemberships = (await import("@/app/api/auth/memberships/route")).GET;
  isPendingInvitationFor = (await import("@/lib/invitations")).isPendingInvitationFor;
}, 30000);
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });

describe.skipIf(!enabled)("staff snapshot on handwritten local native PostgreSQL", () => {
  it("ignores a foreign-hotel audit event even if it references a local membership ID", async () => {
    await db.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId",action,entity,"entityId","createdAt") VALUES ('foreign-a','hotel-b','STAFF_INVITATION_REVOKED','HOTEL_MEMBERSHIP','ma',now())`;
    const body = await (await getStaff()).json();
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ id: "ma", status: "SUSPENDED", invitationPending: true, invitationVersion: "create-a" });
  });
  it("exposes an expired invitation and its version rather than an ordinary removable membership", async () => {
    await db.$executeRaw`UPDATE "AuditLog" SET "createdAt"=now()-interval '8 days' WHERE id='create-a'`;
    try {
      const response = await getStaff();
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body[0]).toMatchObject({ id: "ma", invitationPending: false, invitationExpired: true, invitationVersion: "create-a" });
    } finally {
      await db.$executeRaw`UPDATE "AuditLog" SET "createdAt"=now()-interval '1 minute' WHERE id='create-a'`;
    }
  });
  it("keeps membership and invitation rows in one snapshot while acceptance commits", async () => {
    let read!: () => void, release!: () => void;
    const readDone = new Promise<void>(r => { read = r; });
    gate = { read, release: new Promise<void>(r => { release = r; }) };
    const request = getStaff(); await readDone;
    await db.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='ma'`;
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId",action,entity,"entityId","createdAt") VALUES ('accept-a','hotel-a','STAFF_INVITATION_ACCEPTED','HOTEL_MEMBERSHIP','ma',now())`;
    });
    release(); const response = await request; gate = null;
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toHaveLength(1); expect(body[0]).toMatchObject({ id: "ma", status: "SUSPENDED", invitationPending: true, isActive: false });
    expect(JSON.stringify(body)).not.toContain("Foreign Person");
    const refreshed = await (await getStaff()).json();
    expect(refreshed[0]).toMatchObject({ id: "ma", status: "ACTIVE", invitationPending: false, isActive: true });
  }, 15000);
  it("does not present an active membership as pending when its only invitation event is creation", async () => {
    await db.$executeRaw`DELETE FROM "AuditLog" WHERE id='accept-a'`;
    const body = await (await getStaff()).json();
    expect(body[0]).toMatchObject({ id: "ma", status: "ACTIVE", invitationPending: false, isActive: true });
  });
  it("keeps the signed-in user's active and pending workspaces in one snapshot across a concurrent acceptance", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='SUSPENDED' WHERE id='ma'`;
    let read!: () => void, release!: () => void;
    const readDone = new Promise<void>(r => { read = r; });
    gate = { read, release: new Promise<void>(r => { release = r; }) };
    const request = getMemberships(); await readDone;
    await db.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='ma'`;
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId",action,entity,"entityId","createdAt") VALUES ('accept-new','hotel-a','STAFF_INVITATION_ACCEPTED','HOTEL_MEMBERSHIP','ma',now())`;
    });
    release(); const response = await request; gate = null;
    expect(response.status).toBe(200); const body = await response.json();
    expect(body.memberships).toHaveLength(0); expect(body.pendingInvitations.map((entry: any) => entry.id)).toEqual(["ma"]);
    const refreshed = await (await getMemberships()).json();
    expect(refreshed.pendingInvitations).toHaveLength(0); expect(refreshed.memberships.map((entry: any) => entry.id)).toEqual(["ma"]);
  }, 15000);
  it("withholds membership and invitation snapshots from a deactivated account", async () => {
    await db.$executeRaw`UPDATE "User" SET "isActive"=false WHERE id='a'`;
    try { const response = await getMemberships(); expect(response.status).toBe(403); expect((await response.json()).error).toBe("ACCOUNT_INACTIVE"); }
    finally { await db.$executeRaw`UPDATE "User" SET "isActive"=true WHERE id='a'`; }
  });
  it("requires each invitation event to match its membership's hotel in authorization checks", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='SUSPENDED' WHERE id='ma'`;
    await db.$executeRaw`DELETE FROM "AuditLog" WHERE "hotelId"='hotel-a' AND "entityId"='ma'`;
    await db.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId",action,entity,"entityId") VALUES ('foreign-created','hotel-b','STAFF_INVITATION_CREATED','HOTEL_MEMBERSHIP','ma')`;
    expect(await isPendingInvitationFor("ma", "a", db)).toBe(false);
    expect((await (await getMemberships()).json()).pendingInvitations).toHaveLength(0);
  });
  it("fails closed on a missing audit table and recovers when history returns", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='SUSPENDED' WHERE id='ma'`;
    await db.$executeRawUnsafe('ALTER TABLE "AuditLog" RENAME TO "AuditLog_hidden"');
    try { expect((await getStaff()).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "AuditLog_hidden" RENAME TO "AuditLog"'); }
    expect((await getStaff()).status).toBe(200);
  });
});
