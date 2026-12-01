import { PGlite } from "@electric-sql/pglite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Minimal SQL-backed adapter tests the real service with disposable tables, not
// native Prisma, migrated schema, PostgreSQL advisory locks, or concurrency.
const state = vi.hoisted(() => ({ db: null as any, failAudit: false }));
vi.mock("@/lib/authz", () => ({
  requireRole: () => null,
  ROLE_GROUPS: { GUEST_STAYS: ["RECEPTIONIST"] },
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  $transaction: async (fn: (tx: any) => Promise<unknown>) => {
    const db = state.db;
    await db.exec("BEGIN");
    const tx = {
      $queryRaw: async (parts: TemplateStringsArray) => parts.join("").includes("SELECT EXISTS") ? [{ invalid: false }] : [], // Simulated integrity query and advisory lock; native tests validate SQL.
      reservation: {
        findUnique: async ({ where }: any) => {
          const { id, hotelId } = where.id_hotelId;
          const res = (await db.query('SELECT * FROM reservation WHERE id=$1 AND "hotelId"=$2', [id, hotelId])).rows[0];
          if (!res) return null;
          const rooms = (await db.query('SELECT rr.id, rr."roomId", rr.rate, r.number FROM reservation_room rr JOIN room r ON r.id=rr."roomId" WHERE rr."reservationId"=$1 ORDER BY rr.id', [id])).rows.map((r: any) => ({ ...r, room: { id: r.roomId, number: r.number } }));
          const guest = (await db.query('SELECT "isArchived" FROM guest WHERE id=$1 AND "hotelId"=$2', [res.guestId, hotelId])).rows[0];
          return { ...res, guest, checkInDate: new Date(res.checkInDate), checkOutDate: new Date(res.checkOutDate), rooms, folios: [], priceSnapshots: [] };
        },
        update: async ({ where, data }: any) => db.query('UPDATE reservation SET status=$1 WHERE id=$2 AND "hotelId"=$3', [data.status, where.id_hotelId.id, where.id_hotelId.hotelId]),
      },
      room: {
        findUnique: async ({ where }: any) => (await db.query('SELECT number, status, "isActive" FROM room WHERE id=$1 AND "hotelId"=$2', [where.id_hotelId.id, where.id_hotelId.hotelId])).rows[0] ?? null,
        update: async ({ where, data }: any) => db.query('UPDATE room SET status=$1 WHERE id=$2 AND "hotelId"=$3', [data.status, where.id_hotelId.id, where.id_hotelId.hotelId]),
      },
      auditLog: { create: async ({ data }: any) => { if (state.failAudit) throw new Error('audit unavailable'); return db.query('INSERT INTO audit (action, metadata) VALUES ($1, $2)', [data.action, JSON.stringify(data.metadata)]); } },
      maintenanceTicket: { findFirst: async () => null }, // this fixture has no maintenance rows
      reservationRoom: { findFirst: async () => null }, // this fixture has no competing stays
      folio: { create: async ({ data }: any) => (await db.query('INSERT INTO folio ("hotelId", "reservationId") VALUES ($1,$2) RETURNING id', [data.hotelId, data.reservationId])).rows[0] },
      folioItem: { create: async ({ data }: any) => db.query('INSERT INTO folio_item ("folioId", total) VALUES ($1,$2)', [data.folioId, data.total]) },
    };
    try { const result = await fn(tx); await db.exec("COMMIT"); return result; }
    catch (error) { await db.exec("ROLLBACK"); throw error; }
  },
} }));
import { executeCheckIn } from "@/lib/stay-service";
const tenant = { hotelId: "hotel-a", userId: "staff", role: "RECEPTIONIST" } as any;

beforeEach(async () => {
  state.db = new PGlite(); state.failAudit = false;
  await state.db.exec(`
    CREATE TABLE guest (id text PRIMARY KEY, "hotelId" text NOT NULL, "isArchived" boolean NOT NULL);
    INSERT INTO guest VALUES ('guest','hotel-a',false);
    CREATE TABLE reservation (id text PRIMARY KEY, "hotelId" text NOT NULL, "guestId" text NOT NULL, status text NOT NULL, "checkInDate" date NOT NULL, "checkOutDate" date NOT NULL, discount numeric NOT NULL DEFAULT 0, "paymentMode" text);
    CREATE TABLE room (id text PRIMARY KEY, "hotelId" text NOT NULL, number text NOT NULL, status text NOT NULL, "isActive" boolean NOT NULL);
    CREATE TABLE reservation_room (id text PRIMARY KEY, "reservationId" text NOT NULL, "roomId" text NOT NULL, rate numeric NOT NULL);
    CREATE TABLE folio (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, "hotelId" text NOT NULL, "reservationId" text NOT NULL);
    CREATE TABLE folio_item (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, "folioId" integer NOT NULL, total numeric NOT NULL);
    CREATE TABLE audit (action text NOT NULL, metadata jsonb NOT NULL);
    INSERT INTO reservation VALUES ('stay','hotel-a','guest','CONFIRMED','2026-11-17','2026-11-18',0,NULL);
    INSERT INTO room VALUES ('a','hotel-a','101','AVAILABLE',true), ('b','hotel-a','102','DIRTY',true);
    INSERT INTO reservation_room VALUES ('one','stay','a',3500), ('two','stay','b',3500);
  `);
});
afterEach(async () => { await state.db.close(); state.db = null; });

describe("check-in multi-room readiness with disposable SQL storage", () => {
  it("rejects a dirty second room without creating financial records or changing statuses", async () => {
    await expect(executeCheckIn(tenant, { reservationId: "stay" })).rejects.toThrow(/Room 102/);
    expect((await state.db.query('SELECT status FROM reservation WHERE id=$1', ["stay"])).rows[0].status).toBe("CONFIRMED");
    expect((await state.db.query('SELECT status FROM room ORDER BY id')).rows.map((r: any) => r.status)).toEqual(["AVAILABLE", "DIRTY"]);
    expect((await state.db.query('SELECT * FROM folio')).rows).toHaveLength(0);
    expect((await state.db.query('SELECT * FROM folio_item')).rows).toHaveLength(0);
  });
  it("requires an archived guest to be restored before check-in", async () => {
    await state.db.exec(`UPDATE guest SET "isArchived"=true; UPDATE room SET status='READY' WHERE id='b'`);
    await expect(executeCheckIn(tenant, { reservationId: "stay" })).rejects.toThrow(/restore.*guest/i);
    expect((await state.db.query('SELECT status FROM reservation')).rows[0].status).toBe('CONFIRMED');
    expect((await state.db.query('SELECT status FROM room ORDER BY id')).rows.map((r: any) => r.status)).toEqual(['AVAILABLE', 'READY']);
    expect((await state.db.query('SELECT * FROM folio')).rows).toHaveLength(0);
    expect((await state.db.query('SELECT * FROM audit')).rows).toHaveLength(0);
    await state.db.exec('UPDATE guest SET "isArchived"=false');
    await executeCheckIn(tenant, { reservationId: "stay" });
    expect((await state.db.query('SELECT status FROM reservation')).rows[0].status).toBe('CHECKED_IN');
  });
  it("persists a folio and marks both ready rooms occupied", async () => {
    await state.db.query('UPDATE room SET status=$1 WHERE id=$2', ["READY", "b"]);
    const result = await executeCheckIn(tenant, { reservationId: "stay" });
    expect(result).toMatchObject({ required: 7000, paid: 0, balance: 7000 });
    expect((await state.db.query('SELECT status FROM reservation WHERE id=$1', ["stay"])).rows[0].status).toBe("CHECKED_IN");
    expect((await state.db.query('SELECT status FROM room ORDER BY id')).rows.map((r: any) => r.status)).toEqual(["OCCUPIED", "OCCUPIED"]);
    expect((await state.db.query('SELECT SUM(total)::text AS total FROM folio_item')).rows[0].total).toBe("7000");
    expect((await state.db.query('SELECT action,metadata FROM audit')).rows[0]).toMatchObject({ action: 'CHECK_IN', metadata: { roomIds: ['a', 'b'] } });
  });
  it('rolls back room, reservation and financial writes if the audit fails', async () => {
    await state.db.query('UPDATE room SET status=$1 WHERE id=$2', ['READY', 'b']);
    state.failAudit = true;
    await expect(executeCheckIn(tenant, { reservationId: 'stay' })).rejects.toThrow(/audit record/i);
    expect((await state.db.query('SELECT status FROM reservation')).rows[0].status).toBe('CONFIRMED');
    expect((await state.db.query('SELECT status FROM room ORDER BY id')).rows.map((r: any) => r.status)).toEqual(['AVAILABLE', 'READY']);
    expect((await state.db.query('SELECT * FROM folio')).rows).toHaveLength(0);
    expect((await state.db.query('SELECT * FROM folio_item')).rows).toHaveLength(0);
  });
});
