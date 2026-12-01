// The native test uses the existing pg runtime dependency without bundled type declarations.
// @ts-expect-error pg is intentionally untyped in this repository
import { Client } from "pg";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Negative evidence, not a security approval. This runs ONLY on the explicitly
// prepared disposable cluster/database/role; it must never target a remote DB.
const enabled = process.env.LOCAL_FINANCIAL_ROLE_PROBE === "roles46";
describe.skipIf(!enabled)("financial writer authorization on disposable PostgreSQL", () => {
  it("demonstrates that a restricted shared role can forge a manager settlement, then rolls it back", async () => {
    const admin = new Client({ connectionString:"postgresql://postgres@127.0.0.1:55444/hotel_saas_test_roles46" });
    const runtime = new Client({ connectionString:"postgresql://finance_checker_test_login@127.0.0.1:55444/hotel_saas_test_roles46" });
    await admin.connect();
    try {
      const identity = (await admin.query(`SELECT current_setting('data_directory') AS dir,current_database() AS db`)).rows[0];
      if (path.resolve(identity.dir) !== path.resolve(".cache/verification/data") || identity.db !== "hotel_saas_test_roles46") throw new Error("Refusing non-disposable database");
      const fixture = (await admin.query(`SELECT g."hotelId",g.id AS guest,m."userId" AS actor,pm.id AS method FROM "Guest" g
        JOIN "HotelMembership" m ON m."hotelId"=g."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')
        JOIN "PaymentMethod" pm ON pm."hotelId"=g."hotelId" AND pm."isActive" LIMIT 1`)).rows[0];
      if (!fixture) throw new Error("Missing disposable fixture");
      const folio=randomUUID(), payment=randomUUID();
      await admin.query(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES ($1,$2,$3,false,now(),now())`,[folio,fixture.hotelId,fixture.guest]);
      await admin.query(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES ($1,$2,'ROOM_CHARGE','Authorization fixture',1,100,0,100,now())`,[randomUUID(),folio]);
      await admin.query(`UPDATE "Folio" SET "isClosed"=true WHERE id=$1`,[folio]);
      await runtime.connect();
      try {
        const role=(await runtime.query(`SELECT current_user AS name`)).rows[0].name;
        expect(role).toBe("finance_checker_test_login");
        const meta={folioId:folio,amount:"10.00",reference:null,reason:"Unauthorized test",balanceBefore:"100.00",balanceAfter:"90.00"};
        await runtime.query("BEGIN");
        await runtime.query(`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES ($1,$2,$3,'CLOSED_FOLIO_DEBT_PAYMENT_RECORDED','Payment',$4,$5::jsonb,now())`,[randomUUID(),fixture.hotelId,fixture.actor,payment,JSON.stringify(meta)]);
        await runtime.query(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","createdAt") VALUES ($1,$2,$3,$4,10,'COMPLETED',$5,now())`,[payment,fixture.hotelId,folio,fixture.method,fixture.actor]);
        // Execute deferred constraint triggers as a commit would, before rolling back.
        await runtime.query("SET CONSTRAINTS ALL IMMEDIATE");
        await runtime.query("ROLLBACK");
        const check=await admin.query('SELECT count(*)::int AS n FROM "Payment" WHERE id=$1',[payment]);
        expect(check.rows[0].n).toBe(0);
      } finally { await runtime.end(); }
    } finally { await admin.end(); }
  },30000);
});
