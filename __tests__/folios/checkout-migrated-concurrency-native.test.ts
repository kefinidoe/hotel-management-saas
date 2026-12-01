import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
const enabled = process.env.LOCAL_MIGRATED_CHECKOUT_FIXTURE === "final46";
let db: PrismaClient;
let fixture: { hotelId: string; guestId: string; actorId: string };
beforeAll(async () => {
  if (!enabled) return;
  db = new PrismaClient({ datasources: { db: { url: "postgresql://postgres@127.0.0.1:55444/hotel_saas_test_final46" } } });
  const identity = await db.$queryRaw<Array<{ dir: string; database: string }>>`SELECT current_setting('data_directory') AS dir,current_database() AS database`;
  if (identity.length !== 1 || path.resolve(identity[0].dir) !== path.resolve(".cache/verification/data") || identity[0].database !== "hotel_saas_test_final46") throw new Error("Refusing non-disposable database");
  const rows = await db.$queryRaw<Array<typeof fixture>>`SELECT g."hotelId",g.id AS "guestId",m."userId" AS "actorId" FROM "Guest" g JOIN "HotelMembership" m ON m."hotelId"=g."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER') LIMIT 1`;
  if (rows.length !== 1) throw new Error("Missing local hotel fixture"); fixture=rows[0];
},30000);
afterAll(async () => { if (db) await db.$disconnect(); });
async function stay() {
  const id = randomUUID(), folio = randomUUID(), code = randomUUID();
  await db.$executeRaw`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById","createdAt","updatedAt") VALUES (${id},${fixture.hotelId},${code},${fixture.guestId},now(),now()+interval '1 day','CHECKED_IN','WALK_IN',1,0,${fixture.actorId},now(),now())`;
  await db.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed","createdAt","updatedAt") VALUES (${folio},${fixture.hotelId},${fixture.guestId},${id},false,now(),now())`;
  return { id, folio };
}
describe.skipIf(!enabled)("checkout and folio association on migrated PostgreSQL", () => {
  it.each([
    ["checkout", Prisma.TransactionIsolationLevel.ReadCommitted], ["association", Prisma.TransactionIsolationLevel.ReadCommitted],
    ["checkout", Prisma.TransactionIsolationLevel.RepeatableRead], ["association", Prisma.TransactionIsolationLevel.RepeatableRead],
    ["checkout", Prisma.TransactionIsolationLevel.Serializable], ["association", Prisma.TransactionIsolationLevel.Serializable],
  ] as const)("serializes %s first at %s", async (first,isolation) => {
    const { id, folio } = await stay(), late = randomUUID();
    let acquired!: () => void, release!: () => void;
    const locked = new Promise<void>(r => { acquired=r; }), hold = new Promise<void>(r => { release=r; });
    const checkout = (wait: boolean) => db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id=${id}`;
      await tx.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${folio}`;
      await tx.$executeRaw`UPDATE "Reservation" SET status='CHECKED_OUT' WHERE id=${id}`;
      const metadata = JSON.stringify({ acknowledgedBy: fixture.actorId, balance: 0, folioBalances: [{ folioId: folio, balance: '0.00', wasClosed: false }] });
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${fixture.hotelId},${fixture.actorId},'CHECK_OUT','Reservation',${id},${metadata}::jsonb,now())`;
      if (wait) { acquired(); await hold; }
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
    },{ isolationLevel:isolation,timeout:10000 });
    const associate = (wait: boolean) => db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Reservation" WHERE id=${id}`;
      await tx.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed","createdAt","updatedAt") VALUES (${late},${fixture.hotelId},${fixture.guestId},${id},false,now(),now())`;
      if (wait) { acquired(); await hold; }
    },{ isolationLevel:isolation,timeout:10000 });
    const winner = first === 'checkout' ? checkout(true) : associate(true); await locked;
    const loser = first === 'checkout' ? associate(false) : checkout(false);
    await new Promise(r => setTimeout(r,100)); release();
    const result = await Promise.allSettled([winner,loser]);
    expect(result.map(r => r.status)).toEqual(['fulfilled','rejected']);
    const rows = await db.$queryRaw<Array<{ status: string; late: number; audit: number }>>`SELECT r.status::text AS status,
      (SELECT count(*)::int FROM "Folio" WHERE id=${late}) AS late,
      (SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=${id} AND action='CHECK_OUT') AS audit FROM "Reservation" r WHERE id=${id}`;
    expect(rows[0]).toEqual(first === 'checkout' ? {status:'CHECKED_OUT',late:0,audit:1} : {status:'CHECKED_IN',late:1,audit:0});
  },30000);
});
