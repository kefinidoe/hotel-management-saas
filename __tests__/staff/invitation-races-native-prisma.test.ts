import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", role: "HOTEL_OWNER", userId: "invitee", actor: null as { getStore: () => string | undefined } | null, sessionUserId: "invitee" }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return state.db; } }));
vi.mock("next-auth", () => ({ getServerSession: async () => ({ user: { id: state.sessionUserId } }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/auth-rate-limit", () => ({ limitAuthRequest: async () => null }));
// Quota policy is not exercised here. Preserve the real serializable transaction
// around the actual invitation handler callback, without a subscription fixture.
vi.mock("@/lib/entitlements", () => ({ withUsageLimitLock: async (_hotel: string, _limit: string, _count: number, fn: any) => ({ allowed: true, value: await state.db.$transaction(fn, { isolationLevel: "Serializable" }) }) }));
vi.mock("@/lib/authz", async () => { const { NextResponse } = await import("next/server"); return {
  getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.actor?.getStore() ?? state.userId, role: state.role }),
  requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }),
  requireModule: async () => null, ROLE_GROUPS: { STAFF_ADMIN: ["HOTEL_OWNER", "HOTEL_ADMIN"] },
}; });
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `invitation_race_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let decide: typeof import("@/app/api/auth/invitations/[id]/route").POST;
let revoke: typeof import("@/app/api/staff/[id]/route").DELETE;
let addStaff: typeof import("@/app/api/staff/route").POST;
let reinvite: typeof import("@/app/api/staff/[id]/route").PATCH;
let gate: null | { calls: number; acquired: () => void; attempted: () => void; release: Promise<void> } = null;
let createGate: null | { calls: number; acquired: () => void; attempted: () => void; release: Promise<void> } = null;
let ownerGate: null | { calls: number; bothRead: () => void; release: Promise<void> } = null;
const actorContext = new AsyncLocalStorage<string>();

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
    `CREATE TYPE "HotelRole" AS ENUM ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER','RECEPTIONIST','ACCOUNTANT','CASHIER','WAITER','HOUSEKEEPER','TECHNICIAN')`,
    `CREATE TABLE "Hotel" (id text PRIMARY KEY,name text NOT NULL,slug text NOT NULL,status "HotelStatus" NOT NULL)`,
    `CREATE TABLE "User" (id text PRIMARY KEY,name text NOT NULL,email text NOT NULL,"isActive" boolean NOT NULL)`,
    `CREATE TABLE "HotelMembership" (id text PRIMARY KEY,"hotelId" text NOT NULL,"userId" text NOT NULL,role "HotelRole" NOT NULL,department text,status "MembershipStatus" NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(), UNIQUE("userId","hotelId"))`,
    `CREATE TABLE "InventoryRequest" (id text PRIMARY KEY,"hotelId" text NOT NULL,operation text NOT NULL,"requestKey" text NOT NULL,fingerprint text NOT NULL,response jsonb NOT NULL,"statusCode" integer NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(), UNIQUE("hotelId",operation,"requestKey"))`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "Reservation" (id text PRIMARY KEY,"hotelId" text,"createdById" text)`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text,"cashierId" text)`,
    `CREATE TABLE "HousekeepingTask" (id text PRIMARY KEY,"hotelId" text,"assigneeId" text)`,
    `CREATE TABLE "MaintenanceTicket" (id text PRIMARY KEY,"hotelId" text,"assigneeId" text)`,
    `INSERT INTO "Hotel" VALUES ('hotel-a','Hotel A','alpha','ACTIVE'),('hotel-b','Hotel B','bravo','ACTIVE')`,
    `INSERT INTO "User" VALUES ('invitee','Alice','a@example.test',true),('owner','Owner','owner@example.test',true)`,
    `INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('member','hotel-a','invitee','WAITER','SUSPENDED')`,
    `ALTER TABLE "User" ADD COLUMN phone text`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = new Proxy(db, { get(target, prop, receiver) {
    if (prop !== "$transaction") return Reflect.get(target, prop, receiver);
    return (fn: any, options: any) => db.$transaction(async tx => fn(new Proxy(tx, { get(t, key, r) {
      if (key === "$queryRaw") {
        const raw = Reflect.get(t, key, t);
        return async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const current = createGate;
          const relevant = current && values.some(value => typeof value === "string" && value.includes("STAFF_INVITATION_CREATE"));
          const index = relevant ? ++current.calls : 0;
          if (index === 2) current!.attempted();
          const result = await raw.call(t, strings, ...values);
          if (index === 1) { current!.acquired(); await current!.release; }
          return result;
        };
      }
      if (key !== "hotelMembership") return Reflect.get(t, key, r);
      return new Proxy(t.hotelMembership, { get(model, method, mr) {
        if (method === "count") return async (args: any) => {
          const result = await model.count(args);
          const current = ownerGate;
          if (current) { if (++current.calls === 2) current.bothRead(); await current.release; }
          return result;
        };
        if (method !== "updateMany" && method !== "update" && method !== "delete") return Reflect.get(model, method, mr);
        return async (args: any) => {
          const current = gate; const index = current ? ++current.calls : 0;
          if (current && index === 2) current.attempted();
          const result = await (method === "updateMany" ? model.updateMany(args) : method === "delete" ? model.delete(args) : model.update(args));
          if (current && index === 1) { current.acquired(); await current.release; }
          return result;
        };
      } });
    } })), options);
  } });
  vi.stubEnv("DATABASE_URL", "postgresql://test-role@db.example.test:5432/hms_recovery");
  decide = (await import("@/app/api/auth/invitations/[id]/route")).POST;
  revoke = (await import("@/app/api/staff/[id]/route")).DELETE;
  reinvite = (await import("@/app/api/staff/[id]/route")).PATCH;
  addStaff = (await import("@/app/api/staff/route")).POST;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.sessionUserId = "invitee"; state.userId = "owner"; state.hotelId = "hotel-a"; state.role = "HOTEL_OWNER"; state.actor = null; gate = null; createGate = null; ownerGate = null;
  await db.$executeRaw`INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('member','hotel-a','invitee','WAITER','SUSPENDED') ON CONFLICT (id) DO UPDATE SET status='SUSPENDED', role='WAITER'`;
  await db.$executeRaw`DELETE FROM "Reservation"`;
  await db.$executeRaw`DELETE FROM "HotelMembership" WHERE "userId"='new-invitee'`;
  await db.$executeRaw`DELETE FROM "User" WHERE id='new-invitee'`;
  await db.$executeRaw`DELETE FROM "AuditLog"`;
  await db.$executeRaw`DELETE FROM "InventoryRequest"`;
  await db.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId","createdAt") VALUES ('created','hotel-a','owner','STAFF_INVITATION_CREATED','HOTEL_MEMBERSHIP','member',now()-interval '1 minute')`;
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } vi.unstubAllEnvs(); });
const params = { params: Promise.resolve({ id: "member" }) };
function decideRequest(action: "accept" | "decline", version?: string) { return new Request("http://localhost/api/auth/invitations/member", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", ...(version ? { "X-Expected-Invitation-Id": version } : {}) }, body: JSON.stringify({ action }) }); }
function revokeRequest(intent = "revoke-invitation", version?: string) { return new Request("http://localhost/api/staff/member", { method: "DELETE", headers: { "X-Staff-Removal-Intent": intent, ...(version ? { "X-Expected-Invitation-Id": version } : {}) } }); }
function reinviteRequest(intent?: string, version?: string) { return new Request("http://localhost/api/staff/member", { method: "PATCH", headers: { "content-type": "application/json", ...(intent ? { "X-Staff-Reinvite-Intent": intent } : {}), ...(version ? { "X-Expected-Invitation-Id": version } : {}) }, body: JSON.stringify({ reinvite: true }) }); }

describe.skipIf(!enabled)("native invitation mutation races, handwritten fixture", () => {
  function createInvite(key: string, extra: Record<string, unknown> = {}, actor = "owner") {
    return addStaff(new Request("http://localhost/api/staff", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key, "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": actor, "x-staff-create-intent": "invite-existing" }, body: JSON.stringify({ name: "New Person", email: "new@example.test", role: "WAITER", ...extra }) }));
  }
  it("creates an existing-account invitation and recovers after later consent without storing credentials", async () => {
    await db.$executeRaw`INSERT INTO "User" (id,name,email,"isActive") VALUES ('new-invitee','New Person','new@example.test',true)`;
    const first = await createInvite("create-key"); expect(first.status).toBe(202); const saved = await first.json();
    expect(saved.status).toBe("SUSPENDED"); expect(saved.invitationPending).toBe(true);
    expect((await createInvite("create-key")).status).toBe(202);
    expect((await createInvite("create-key", { role: "CASHIER" })).status).toBe(409);
    expect((await createInvite("create-key", { password: "secret-value" })).status).toBe(400);
    state.userId = "someone-else"; expect((await createInvite("create-key", {}, "someone-else")).status).toBe(409); state.userId = "owner";
    state.sessionUserId = "new-invitee";
    const accept = await decide(new Request(`http://localhost/api/auth/invitations/${saved.id}`, { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "x-expected-invitation-id": saved.invitationVersion, "idempotency-key": "accept-new", "x-expected-actor-id": "new-invitee", "x-expected-hotel-id": "hotel-a" }, body: JSON.stringify({ action: "accept" }) }), { params: Promise.resolve({ id: saved.id }) });
    expect(accept.status).toBe(200); expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: saved.id } })).status).toBe("ACTIVE");
    expect((await createInvite("create-key")).status).toBe(202);
    expect(await db.inventoryRequest.count()).toBe(2); expect(await db.hotelMembership.count({ where: { userId: "new-invitee" } })).toBe(1);
    expect(JSON.stringify(await db.inventoryRequest.findMany())).not.toContain("secret-value");
  });
  const staffChange = (key: string, body: object = { role: "CASHIER" }, expectedRole = "WAITER", expectedStatus = "ACTIVE") => reinvite(new Request("http://localhost/api/staff/member", { method: "PATCH", headers: { "content-type": "application/json", "idempotency-key": key, "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": state.userId, "x-expected-staff-role": expectedRole, "x-expected-staff-status": expectedStatus }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: "member" }) });
  it("recovers membership changes only for the original actor, payload and reviewed state", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    const first = await staffChange("change-key"); expect(first.status).toBe(200); const saved = await first.json();
    await db.$executeRaw`UPDATE "HotelMembership" SET role='MANAGER' WHERE id='member'`;
    expect(await (await staffChange("change-key")).json()).toEqual(saved);
    expect((await staffChange("change-key", { role: "MANAGER" })).status).toBe(409);
    state.userId = "other"; expect((await staffChange("change-key")).status).toBe(409); state.userId = "owner";
    expect((await staffChange("new-key")).status).toBe(409);
    await db.$executeRaw`UPDATE "InventoryRequest" SET response='{}' WHERE "requestKey"='change-key'`;
    expect((await staffChange("change-key")).status).toBe(409);
    expect(await db.auditLog.count({ where: { action: "STAFF_MEMBERSHIP_UPDATED" } })).toBe(1);
  });
  it.each(["role", "suspend"] as const)("same-key concurrent %s commits once and safely replays", async kind => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    const body = kind === "role" ? { role: "CASHIER" } : { status: "SUSPENDED" };
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const first = staffChange("staff-race", body); await locked; const second = staffChange("staff-race", body); await waiting; release();
    const responses = await Promise.all([first, second]); gate = null;
    expect(responses[0].status).toBe(200); expect([200,409]).toContain(responses[1].status);
    expect((await staffChange("staff-race", body)).status).toBe(200);
    expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count({ where: { action: "STAFF_MEMBERSHIP_UPDATED" } })).toBe(1);
  }, 20000);
  it.each(["role-first", "suspend-first"] as const)("rejects competing reviewed staff changes with %s", async order => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const role = () => staffChange("role-key", { role: "CASHIER" });
    const suspend = () => staffChange("suspend-key", { status: "SUSPENDED" });
    const first = order === "role-first" ? role() : suspend(); await locked;
    const second = order === "role-first" ? suspend() : role(); await waiting; release();
    const responses = await Promise.all([first, second]); gate = null;
    expect(responses[0].status).toBe(200); expect(responses[1].status).toBe(409);
    expect((await (order === "role-first" ? suspend() : role())).status).toBe(409);
    expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count({ where: { action: "STAFF_MEMBERSHIP_UPDATED" } })).toBe(1);
  }, 20000);
  it("requires current authority before replaying a historical promotion", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    expect((await staffChange("promotion", { role: "HOTEL_OWNER" })).status).toBe(200);
    state.role = "HOTEL_ADMIN";
    expect((await staffChange("promotion", { role: "HOTEL_OWNER" })).status).toBe(403);
    expect(await db.inventoryRequest.count()).toBe(1);
  });
  const removeMember = (key: string, overrides: Record<string, string> = {}) => revoke(new Request("http://localhost/api/staff/member", { method: "DELETE", headers: { "idempotency-key": key, "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": state.userId, "x-staff-removal-intent": "remove-membership", "x-expected-staff-role": "WAITER", "x-expected-staff-status": "ACTIVE", "x-expected-staff-user-id": "invitee", ...overrides } }), params);
  it.each(["deleted", "suspended"] as const)("recovers a %s membership removal and verifies context", async outcome => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    if (outcome === "suspended") await db.$executeRaw`INSERT INTO "Reservation" (id,"hotelId","createdById") VALUES ('history','hotel-a','invitee')`;
    const first = await removeMember("removal-key"); expect(first.status).toBe(200); const saved = await first.json(); expect(saved).toEqual({ id: "member", ok: true, mode: outcome });
    expect(await (await removeMember("removal-key")).json()).toEqual(saved);
    expect((await removeMember("removal-key", { "x-expected-staff-role": "CASHIER" })).status).toBe(409);
    state.userId = "other"; expect((await removeMember("removal-key")).status).toBe(409); state.userId = "owner";
    expect((await removeMember("removal-key", { "x-expected-hotel-id": "hotel-b" })).status).toBe(409);
    expect(await db.auditLog.count({ where: { action: { in: ["STAFF_MEMBERSHIP_SUSPENDED", "STAFF_MEMBERSHIP_REMOVED"] } } })).toBe(1);
    await db.$executeRaw`UPDATE "InventoryRequest" SET response='{}' WHERE "requestKey"='removal-key'`;
    expect((await removeMember("removal-key")).status).toBe(409);
  });
  it.each(["deleted", "suspended"] as const)("serializes and recovers same-key concurrent %s removals", async outcome => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    if (outcome === "suspended") await db.$executeRaw`INSERT INTO "Reservation" (id,"hotelId","createdById") VALUES ('history','hotel-a','invitee')`;
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const first = removeMember("remove-race"); await locked; const second = removeMember("remove-race"); await waiting; release();
    const responses = await Promise.all([first, second]); gate = null;
    expect(responses[0].status).toBe(200); expect([200,409]).toContain(responses[1].status);
    expect(await (await removeMember("remove-race")).json()).toEqual({ id: "member", ok: true, mode: outcome });
    expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count({ where: { action: { in: ["STAFF_MEMBERSHIP_SUSPENDED", "STAFF_MEMBERSHIP_REMOVED"] } } })).toBe(1);
  }, 20000);
  it.each(["role-first", "remove-first"] as const)("coordinates removal and role change when %s", async firstKind => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const role = () => staffChange("role-versus-remove", { role: "CASHIER" });
    const remove = () => removeMember("remove-versus-role");
    const first = firstKind === "role-first" ? role() : remove(); await locked;
    const second = firstKind === "role-first" ? remove() : role(); await waiting; release();
    const responses = await Promise.all([first, second]); gate = null;
    expect(responses[0].status).toBe(200); expect(responses[1].status).toBe(409);
    const retry = await (firstKind === "role-first" ? remove() : role()); expect([404,409]).toContain(retry.status);
    expect(await db.inventoryRequest.count()).toBe(1);
  }, 20000);
  it("does not replay an owner removal after the actor loses owner authority", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE', role='HOTEL_OWNER' WHERE id='member'`;
    await db.$executeRaw`INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('owner-membership','hotel-a','owner','HOTEL_OWNER','ACTIVE')`;
    const ownerRemoval = () => removeMember("owner-remove", { "x-expected-staff-role": "HOTEL_OWNER" });
    try {
      expect((await ownerRemoval()).status).toBe(200);
      state.role = "HOTEL_ADMIN"; expect((await ownerRemoval()).status).toBe(403);
    } finally { await db.$executeRaw`DELETE FROM "HotelMembership" WHERE id='owner-membership'`; }
  });
  it("rejects stale reviewed identity and rolls deletion back if recovery storage fails", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    expect((await removeMember("stale", { "x-expected-staff-role": "CASHIER" })).status).toBe(409);
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_remove CHECK (operation <> 'STAFF_MEMBERSHIP_REMOVE')`);
    try { await expect(removeMember("fail-remove")).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_remove`); }
    expect(await db.hotelMembership.findUnique({ where: { id: "member" } })).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "STAFF_MEMBERSHIP_REMOVED" } })).toBe(0);
    expect((await removeMember("fail-remove")).status).toBe(200);
  });
  it("rolls staff change back if the recovery record cannot be written", async () => {
    await db.$executeRaw`UPDATE "HotelMembership" SET status='ACTIVE' WHERE id='member'`;
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_staff CHECK (operation <> 'STAFF_MEMBERSHIP_UPDATE')`);
    try { await expect(staffChange("fail-staff")).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_staff`); }
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).role).toBe("WAITER");
    expect(await db.auditLog.count({ where: { action: "STAFF_MEMBERSHIP_UPDATED" } })).toBe(0);
    expect((await staffChange("fail-staff")).status).toBe(200);
  });
  it("serializes simultaneous same-key creation before issuing one invitation", async () => {
    await db.$executeRaw`INSERT INTO "User" (id,name,email,"isActive") VALUES ('new-invitee','New Person','new@example.test',true)`;
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    createGate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const first = createInvite("race-create"); await locked; const second = createInvite("race-create"); await waiting; release();
    const responses = await Promise.all([first, second]); createGate = null;
    expect(responses.map(r => r.status)).toEqual([202,202]); expect(await responses[0].json()).toEqual(await responses[1].json());
    expect(await db.hotelMembership.count({ where: { userId: "new-invitee" } })).toBe(1); expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count()).toBe(2);
  }, 20000);
  it("does not create an account in invite-only mode and rolls back an invitation if recovery storage fails", async () => {
    expect((await createInvite("unknown")).status).toBe(404);
    await db.$executeRaw`INSERT INTO "User" (id,name,email,"isActive") VALUES ('new-invitee','New Person','new@example.test',true)`;
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT fail_create_invite CHECK (operation <> 'STAFF_INVITATION_CREATE')`);
    try { expect((await createInvite("create-key")).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT fail_create_invite'); }
    expect(await db.hotelMembership.count({ where: { userId: "new-invitee" } })).toBe(0); expect(await db.auditLog.count()).toBe(1);
    expect((await createInvite("create-key")).status).toBe(202);
  });
  function adminRequest(kind: "reinvite" | "revoke", key: string, intent: string, version?: string, actor = "owner") {
    const headers = { "content-type": "application/json", "idempotency-key": key, "x-expected-hotel-id": "hotel-a", "x-expected-actor-id": actor,
      [kind === "reinvite" ? "x-staff-reinvite-intent" : "x-staff-removal-intent"]: intent, ...(version ? { "x-expected-invitation-id": version } : {}) };
    return kind === "reinvite" ? reinvite(new Request("http://localhost/api/staff/member", { method: "PATCH", headers, body: JSON.stringify({ reinvite: true }) }), params)
      : revoke(new Request("http://localhost/api/staff/member", { method: "DELETE", headers }), params);
  }
  it("recovers a revocation after a later invitation, without revoking that newer offer", async () => {
    const first = await adminRequest("revoke", "revoke-key", "revoke-invitation", "created"); expect(first.status).toBe(200);
    const retry = await adminRequest("revoke", "revoke-key", "revoke-invitation", "created"); expect(await retry.json()).toEqual(await first.json());
    const newer = await adminRequest("reinvite", "renew-key", "no-invitation"); expect(newer.status).toBe(200); const offer = (await newer.json()).invitationVersion;
    expect((await adminRequest("revoke", "revoke-key", "revoke-invitation", "created")).status).toBe(200);
    expect((await decide(decideRequest("accept", offer), params)).status).toBe(200);
    expect(await db.auditLog.count()).toBe(4);
  });
  it("replays re-invitation after acceptance, rejects different actor/key intent and rolls back on recovery failure", async () => {
    expect((await adminRequest("revoke", "revoke-key", "revoke-invitation", "created")).status).toBe(200);
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_admin_recovery CHECK (operation <> 'STAFF_INVITATION_CHANGE' OR "requestKey" <> 'renew-key')`);
    try { await expect(adminRequest("reinvite", "renew-key", "no-invitation")).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_admin_recovery'); }
    expect(await db.auditLog.count()).toBe(2);
    const invited = await adminRequest("reinvite", "renew-key", "no-invitation"); expect(invited.status).toBe(200); const data = await invited.json();
    state.userId = "someone-else"; expect((await adminRequest("reinvite", "renew-key", "no-invitation", undefined, "someone-else")).status).toBe(409); state.userId = "owner";
    expect((await adminRequest("reinvite", "renew-key", "renew-expired", "created")).status).toBe(409);
    expect((await decide(decideRequest("accept", data.invitationVersion), params)).status).toBe(200);
    expect((await adminRequest("reinvite", "renew-key", "no-invitation")).status).toBe(200);
    expect(await db.auditLog.count()).toBe(4);
  });
  it.each(["reinvite", "revoke"] as const)("serializes same-key concurrent admin %s and replays once", async kind => {
    if (kind === "reinvite") await db.$executeRaw`UPDATE "AuditLog" SET "createdAt"=now()-interval '9 days' WHERE id='created'`;
    const action = () => kind === "reinvite" ? adminRequest("reinvite", "race-admin", "renew-expired", "created") : adminRequest("revoke", "race-admin", "revoke-invitation", "created");
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const first = action(); await locked; const second = action(); await waiting; release();
    const results = await Promise.all([first, second]); gate = null;
    expect(results[0].status).toBe(200); expect([200,409]).toContain(results[1].status);
    expect((await action()).status).toBe(200); expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count()).toBe(2);
  }, 20000);
  it.each(["revoke-first", "accept-first"] as const)("coordinates keyed admin revocation versus invitee consent: %s", async order => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }); const waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const revokeOp = () => adminRequest("revoke", "contended", "revoke-invitation", "created");
    const acceptOp = () => keyedDecision("accept", "consent", "created");
    const first = order === "revoke-first" ? revokeOp() : acceptOp(); await locked;
    const second = order === "revoke-first" ? acceptOp() : revokeOp(); await waiting; release();
    const results = await Promise.all([first, second]); gate = null;
    expect(results[0].status).toBe(200); expect([404,409]).toContain(results[1].status);
    expect(await db.auditLog.count()).toBe(2); expect(await db.inventoryRequest.count()).toBe(1);
    if (order === "revoke-first") { expect((await revokeOp()).status).toBe(200); expect((await acceptOp()).status).toBe(404); }
    else { expect((await acceptOp()).status).toBe(200); expect((await revokeOp()).status).toBe(409); }
  }, 20000);
  it("fails closed on corrupt saved admin invitation results", async () => {
    expect((await adminRequest("revoke", "revoke-key", "revoke-invitation", "created")).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response='{}'::jsonb WHERE "requestKey"='revoke-key'`);
    expect((await adminRequest("revoke", "revoke-key", "revoke-invitation", "created")).status).toBe(409);
  });
  function keyedDecision(action: "accept" | "decline", key = "decision-key", version = "created", actor = "invitee", hotel = "hotel-a") {
    return decide(new Request("http://localhost/api/auth/invitations/member", { method: "POST", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "idempotency-key": key, "x-expected-invitation-id": version, "x-expected-actor-id": actor, "x-expected-hotel-id": hotel }, body: JSON.stringify({ action }) }), params);
  }
  it.each(["accept", "decline"] as const)("replays an actor- and offer-bound %s decision and rejects conflicts", async action => {
    const first = await keyedDecision(action); expect(first.status).toBe(200);
    const retry = await keyedDecision(action); expect(retry.status).toBe(200); expect(await retry.json()).toEqual(await first.json());
    expect((await keyedDecision(action === "accept" ? "decline" : "accept")).status).toBe(409);
    expect((await keyedDecision(action, "decision-key", "other-version")).status).toBe(409);
    expect((await keyedDecision(action, "decision-key", "created", "wrong")).status).toBe(409);
    state.sessionUserId = "owner"; expect((await keyedDecision(action, "decision-key", "created", "owner")).status).toBe(404);
    expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count()).toBe(2);
  });
  it.each(["accept", "decline"] as const)("serializes same-key concurrent %s attempts and replays once", async action => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }); const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }) };
    const first = keyedDecision(action); await locked; const second = keyedDecision(action); await waiting; release();
    const responses = await Promise.all([first, second]); gate = null;
    expect(responses[0].status).toBe(200); expect([200, 409]).toContain(responses[1].status);
    expect((await keyedDecision(action)).status).toBe(200); expect(await db.inventoryRequest.count()).toBe(1); expect(await db.auditLog.count()).toBe(2);
  }, 20000);
  it("fails closed on a corrupt stored response and rolls back when recovery storage fails", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT reject_invitation CHECK (operation <> 'INVITATION_DECISION')`);
    try { expect((await keyedDecision("accept")).status).toBe(500); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "InventoryRequest" DROP CONSTRAINT reject_invitation'); }
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).status).toBe("SUSPENDED"); expect(await db.auditLog.count()).toBe(1);
    expect((await keyedDecision("accept")).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response='{}'::jsonb WHERE operation='INVITATION_DECISION'`);
    expect((await keyedDecision("accept")).status).toBe(409);
  });
  it("replays a declined invitation even after a newer offer was created, without deciding the newer offer", async () => {
    expect((await keyedDecision("decline")).status).toBe(200);
    await db.$executeRawUnsafe(`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId","createdAt") VALUES ('new-offer','hotel-a','owner','STAFF_INVITATION_CREATED','HOTEL_MEMBERSHIP','member',now()+interval '1 second')`);
    expect((await keyedDecision("decline")).status).toBe(200);
    expect(await db.auditLog.count()).toBe(3); expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).status).toBe("SUSPENDED");
  });
  it.each(["demote", "suspend", "remove"] as const)("preserves an active owner when two owners concurrently %s each other", async action => {
    await db.$executeRawUnsafe(`INSERT INTO "User" VALUES ('owner-a','Owner A','ownera@example.test',true),('owner-b','Owner B','ownerb@example.test',true)`);
    await db.$executeRawUnsafe(`INSERT INTO "HotelMembership" (id,"hotelId","userId",role,status) VALUES ('owner-a-membership','hotel-a','owner-a','HOTEL_OWNER','ACTIVE'),('owner-b-membership','hotel-a','owner-b','HOTEL_OWNER','ACTIVE')`);
    state.actor = actorContext;
    let bothRead!: () => void, release!: () => void;
    const both = new Promise<void>(r => { bothRead = r; });
    ownerGate = { calls: 0, bothRead, release: new Promise<void>(r => { release = r; }) };
    const request = (actor: string, target: string) => actorContext.run(actor, () => {
      const targetParams = { params: Promise.resolve({ id: target }) };
      if (action === "remove") return revoke(new Request(`http://localhost/api/staff/${target}`, { method: "DELETE", headers: { "X-Staff-Removal-Intent": "remove-membership" } }), targetParams);
      return reinvite(new Request(`http://localhost/api/staff/${target}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(action === "demote" ? { role: "MANAGER" } : { status: "SUSPENDED" }) }), targetParams);
    });
    try {
      const a = request("owner-a", "owner-b-membership");
      const b = request("owner-b", "owner-a-membership");
      await both; release();
      const responses = await Promise.all([a, b]); ownerGate = null;
      expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
      const remaining = await db.hotelMembership.findMany({ where: { hotelId: "hotel-a", role: "HOTEL_OWNER", status: "ACTIVE" } });
      expect(remaining).toHaveLength(1);
      const recorded = await db.auditLog.findMany({ where: { hotelId: "hotel-a", entity: "HOTEL_MEMBERSHIP", entityId: { in: ["owner-a-membership", "owner-b-membership"] } } });
      expect(recorded).toHaveLength(1);
      const otherActor = remaining[0].userId === "owner-a" ? "owner-b" : "owner-a";
      expect((await request(otherActor, remaining[0].id)).status).not.toBe(200);
    } finally {
      ownerGate = null; state.actor = null;
      await db.$executeRawUnsafe(`DELETE FROM "HotelMembership" WHERE id IN ('owner-a-membership','owner-b-membership')`);
      await db.$executeRawUnsafe(`DELETE FROM "User" WHERE id IN ('owner-a','owner-b')`);
    }
  }, 15000);
  it("rolls back a revocation when the mandatory audit insert fails", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_fail CHECK (action <> 'STAFF_INVITATION_REVOKED')`);
    try { await expect(revoke(revokeRequest(), params)).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_fail`); }
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).status).toBe("SUSPENDED");
    expect((await db.auditLog.findMany({ where: { entityId: "member" } })).map(row => row.action)).toEqual(["STAFF_INVITATION_CREATED"]);
    expect((await revoke(revokeRequest(), params)).status).toBe(200);
  });
  it("rolls back acceptance when its audit fails, and allows a fresh retry", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT fixture_fail CHECK (action <> 'STAFF_INVITATION_ACCEPTED')`);
    try { expect((await decide(decideRequest("accept"), params)).status).toBe(500); }
    finally { await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" DROP CONSTRAINT fixture_fail`); }
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).status).toBe("SUSPENDED");
    expect((await db.auditLog.findMany({ where: { entityId: "member" } })).map(row => row.action)).toEqual(["STAFF_INVITATION_CREATED"]);
    expect((await decide(decideRequest("accept"), params)).status).toBe(200);
  });
  it("does not turn a repeated revocation into deletion or silently revoke with removal intent", async () => {
    expect((await revoke(revokeRequest("remove-membership"), params)).status).toBe(409);
    expect((await revoke(revokeRequest(), params)).status).toBe(200);
    expect((await revoke(revokeRequest(), params)).status).toBe(409);
    const legacyRetry = new Request("http://localhost/api/staff/member", { method: "DELETE" });
    expect((await revoke(legacyRetry, params)).status).toBe(409);
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).status).toBe("SUSPENDED");
    expect((await db.auditLog.findMany({ where: { entityId: "member", action: "STAFF_INVITATION_REVOKED" } })).length).toBe(1);
  });
  it("requires a matching expired version or an absence of invitation before issuing a guarded offer", async () => {
    const before = await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } });
    expect((await reinvite(reinviteRequest("no-invitation"), params)).status).toBe(409);
    expect((await reinvite(reinviteRequest("renew-expired", "created"), params)).status).toBe(409);
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).updatedAt).toEqual(before.updatedAt);
    await db.$executeRaw`UPDATE "AuditLog" SET "createdAt"=now()-interval '8 days' WHERE id='created'`;
    expect((await reinvite(reinviteRequest("renew-expired", "wrong"), params)).status).toBe(409);
    const success = await reinvite(reinviteRequest("renew-expired", "created"), params);
    expect(success.status).toBe(200);
    const fresh = (await success.json()).invitationVersion;
    expect((await reinvite(reinviteRequest("renew-expired", "created"), params)).status).toBe(409);
    expect((await reinvite(reinviteRequest("no-invitation"), params)).status).toBe(409);
    expect((await decide(decideRequest("accept", fresh), params)).status).toBe(200);
    expect(await db.auditLog.count({ where: { entityId: "member", action: "STAFF_INVITATION_CREATED" } })).toBe(2);
  });
  it("rejects overlapping guarded renewals of the same expired invitation", async () => {
    await db.$executeRaw`UPDATE "AuditLog" SET "createdAt"=now()-interval '8 days' WHERE id='created'`;
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }), waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const renew = () => reinvite(reinviteRequest("renew-expired", "created"), params);
    const first = renew(); await locked; const second = renew(); await waiting; release();
    const responses = await Promise.all([first, second]); gate = null;
    expect(responses.map(r => r.status)).toEqual([200, 409]);
    expect((await renew()).status).toBe(409);
    expect(await db.auditLog.count({ where: { entityId: "member", action: "STAFF_INVITATION_CREATED" } })).toBe(2);
  }, 15000);
  it("revokes an expired unaccepted invitation using its observed version without deleting the membership", async () => {
    await db.$executeRaw`UPDATE "AuditLog" SET "createdAt" = now() - interval '8 days' WHERE id='created'`;
    expect((await decide(decideRequest("accept", "created"), params)).status).toBe(404);
    expect((await revoke(revokeRequest("revoke-invitation", "wrong-version"), params)).status).toBe(409);
    expect((await revoke(revokeRequest("revoke-invitation", "created"), params)).status).toBe(200);
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).status).toBe("SUSPENDED");
    expect(await db.auditLog.count({ where: { entityId: "member", action: "STAFF_INVITATION_REVOKED" } })).toBe(1);
    expect((await revoke(revokeRequest("revoke-invitation", "created"), params)).status).toBe(409);
  });
  it("does not revoke a renewed offer using the previously viewed invitation version", async () => {
    const renewed = await reinvite(reinviteRequest(), params);
    expect(renewed.status).toBe(200);
    const body = await renewed.json();
    const latest = await db.auditLog.findFirstOrThrow({ where: { entityId: "member", action: "STAFF_INVITATION_CREATED" }, orderBy: { createdAt: "desc" } });
    expect(body.invitationVersion).toBe(latest.id);
    expect(latest.id).not.toBe("created");
    expect((await revoke(revokeRequest("revoke-invitation", "created"), params)).status).toBe(409);
    expect(await db.auditLog.count({ where: { entityId: "member", action: "STAFF_INVITATION_REVOKED" } })).toBe(0);
    expect((await revoke(revokeRequest("revoke-invitation", latest.id), params)).status).toBe(200);
    expect((await revoke(revokeRequest("revoke-invitation", latest.id), params)).status).toBe(409);
  });
  it.each(["reinvite", "revoke"] as const)("coordinates a version-bound revoke and reinvite when %s writes first", async firstAction => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }), waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const invite = () => reinvite(reinviteRequest(), params);
    const remove = () => revoke(revokeRequest("revoke-invitation", "created"), params);
    const first = firstAction === "reinvite" ? invite() : remove(); await locked;
    const second = firstAction === "reinvite" ? remove() : invite(); await waiting; release();
    const [winner, loser] = await Promise.all([first, second]); gate = null;
    expect(winner.status).toBe(200); expect(loser.status).toBe(409);
    const revoked = await db.auditLog.count({ where: { entityId: "member", action: "STAFF_INVITATION_REVOKED" } });
    expect(revoked).toBe(firstAction === "revoke" ? 1 : 0);
    if (firstAction === "reinvite") {
      expect((await remove()).status).toBe(409);
      const newVersion = (await winner.json()).invitationVersion;
      expect((await revoke(revokeRequest("revoke-invitation", newVersion), params)).status).toBe(200);
    } else {
      const fresh = await invite();
      expect(fresh.status).toBe(200);
      expect((await remove()).status).toBe(409);
    }
  }, 15000);
  it("denies foreign hotel and unauthorized staff revocation", async () => {
    state.hotelId = "hotel-b"; expect((await revoke(revokeRequest(), params)).status).toBe(404);
    state.hotelId = "hotel-a"; state.role = "WAITER"; expect((await revoke(revokeRequest(), params)).status).toBe(403);
    expect((await db.auditLog.findMany({ where: { entityId: "member" } })).map(row => row.action)).toEqual(["STAFF_INVITATION_CREATED"]);
  });
  it.each(["accept", "reinvite"] as const)("serializes concurrent acceptance and reinvitation when %s wins", async firstAction => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }), waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const accept = () => decide(decideRequest("accept", "created"), params);
    const invite = () => reinvite(reinviteRequest(), params);
    const first = firstAction === "accept" ? accept() : invite(); await locked;
    const second = firstAction === "accept" ? invite() : accept(); await waiting; release();
    const [winner, loser] = await Promise.all([first, second]); gate = null;
    expect(winner.status).toBe(200); expect(loser.status).toBe(409);
    const member = await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } });
    expect(member.status).toBe(firstAction === "accept" ? "ACTIVE" : "SUSPENDED");
    const actions = (await db.auditLog.findMany({ where: { entityId: "member" } })).map(row => row.action);
    expect(actions.filter(action => action === "STAFF_INVITATION_CREATED")).toHaveLength(firstAction === "reinvite" ? 2 : 1);
    expect(actions.filter(action => action === "STAFF_INVITATION_ACCEPTED")).toHaveLength(firstAction === "accept" ? 1 : 0);
    if (firstAction === "reinvite") {
      expect((await accept()).status).toBe(404); // the earlier offer cannot authorize the renewed invitation
      const latest = await db.auditLog.findFirstOrThrow({ where: { entityId: "member", action: "STAFF_INVITATION_CREATED" }, orderBy: { createdAt: "desc" } });
      expect(latest.id).not.toBe("created");
      expect((await decide(decideRequest("accept", latest.id), params)).status).toBe(200);
    } else expect((await invite()).status).toBe(400);
  }, 15000);
  it.each(["accept", "decline"] as const)("decides %s first while a revocation waits", async decision => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }), waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const first = decide(decideRequest(decision), params); await locked;
    const second = revoke(revokeRequest(), params); await waiting; release();
    const [winner, loser] = await Promise.all([first, second]); gate = null;
    expect(winner.status).toBe(200); expect(loser.status).toBe(409);
    const member = await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } });
    expect(member.status).toBe(decision === "accept" ? "ACTIVE" : "SUSPENDED");
    const actions = (await db.auditLog.findMany({ where: { entityId: "member" } })).map(row => row.action);
    expect(actions).toContain(decision === "accept" ? "STAFF_INVITATION_ACCEPTED" : "STAFF_INVITATION_DECLINED");
    expect(actions).not.toContain("STAFF_INVITATION_REVOKED");
    expect((await decide(decideRequest(decision), params)).status).toBe(404);
  }, 15000);
  it.each(["accept", "decline"] as const)("revokes first while %s waits", async decision => {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired = r; }), waiting = new Promise<void>(r => { attempted = r; });
    gate = { calls: 0, acquired, attempted, release: new Promise<void>(r => { release = r; }) };
    const first = revoke(revokeRequest(), params); await locked;
    const second = decide(decideRequest(decision), params); await waiting; release();
    const [winner, loser] = await Promise.all([first, second]); gate = null;
    expect(winner.status).toBe(200); expect(loser.status).toBe(409);
    expect((await db.hotelMembership.findUniqueOrThrow({ where: { id: "member" } })).status).toBe("SUSPENDED");
    const actions = (await db.auditLog.findMany({ where: { entityId: "member" } })).map(row => row.action);
    expect(actions).toContain("STAFF_INVITATION_REVOKED");
    expect(actions).not.toContain(decision === "accept" ? "STAFF_INVITATION_ACCEPTED" : "STAFF_INVITATION_DECLINED");
    expect((await decide(decideRequest(decision), params)).status).toBe(404);
  }, 15000);
  it("permits a separately confirmed membership removal after a revocation", async () => {
    expect((await revoke(revokeRequest(), params)).status).toBe(200);
    const response = await revoke(revokeRequest("remove-membership"), params);
    expect(response.status).toBe(200); expect((await response.json()).mode).toBe("deleted");
    expect(await db.hotelMembership.findUnique({ where: { id: "member" } })).toBeNull();
    expect((await db.auditLog.findMany({ where: { entityId: "member" } })).map(row => row.action)).toContain("STAFF_MEMBERSHIP_REMOVED");
  });
});
