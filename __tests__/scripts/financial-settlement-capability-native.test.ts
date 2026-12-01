// @ts-expect-error pg has no bundled declarations in this repository
import { Client } from "pg";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { signSettlement } from "@/proposals/financial-engine/actor-capability/settlement-signature.mjs";

// Only the specially prepared disposable cluster and database can run this.
describe.skipIf(process.env.LOCAL_FINANCIAL_CAPABILITY_PROBE !== "capabilities")("settlement capability research prototype", () => {
  it("rejects unsigned, forged, expired and modified claims while accepting an exact short-lived claim", async () => {
    const admin = new Client({connectionString:"postgresql://postgres@127.0.0.1:55444/hotel_saas_test_capabilities"});
    const writer = new Client({connectionString:"postgresql://financial_capability_test_login@127.0.0.1:55444/hotel_saas_test_capabilities"});
    await admin.connect();
    try {
      const info=(await admin.query("SELECT current_setting('data_directory') AS dir,current_database() AS db")).rows[0];
      if (path.resolve(info.dir)!==path.resolve(".cache/verification/data") || info.db!=="hotel_saas_test_capabilities") throw new Error("Refusing non-disposable database");
      const fixture=(await admin.query(`SELECT g."hotelId",g.id AS guest,m."userId" AS actor,pm.id AS method FROM "Guest" g
        JOIN "HotelMembership" m ON m."hotelId"=g."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')
        JOIN "User" u ON u.id=m."userId" AND u."isActive"
        JOIN "PaymentMethod" pm ON pm."hotelId"=g."hotelId" AND pm."isActive" LIMIT 1`)).rows[0];
      if (!fixture) throw new Error("Missing disposable fixture");
      const secret=randomBytes(32), folio=randomUUID(), payment=randomUUID();
      await admin.query(`INSERT INTO financial_capability_private.key_material (id,secret) VALUES (true,$1) ON CONFLICT (id) DO UPDATE SET secret=EXCLUDED.secret`,[secret]);
      await admin.query(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES ($1,$2,$3,false,now(),now())`,[folio,fixture.hotelId,fixture.guest]);
      await admin.query(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES ($1,$2,'ROOM_CHARGE','Capability fixture',1,100,0,100,now())`,[randomUUID(),folio]);
      await admin.query(`UPDATE "Folio" SET "isClosed"=true WHERE id=$1`,[folio]);
      await writer.connect();
      try {
        await expect(writer.query('SELECT secret FROM financial_capability_private.key_material')).rejects.toThrow();
        const claim={paymentId:payment, hotelId:fixture.hotelId, actorId:fixture.actor, folioId:folio, methodId:fixture.method, amount:"10.00", reference:null, idempotencyKey:null, requestFingerprint:null, reason:"Authorized test", expires: Math.floor(Date.now()/1000)+20};
        const signature=signSettlement(secret,claim);
        const attempt=async (expires: number | null, sig: string | null, amount="10.00", reason="Authorized test", commit=false) => {
          await writer.query("BEGIN");
          let committed=false;
          try {
            if(expires!==null) await writer.query(`SELECT set_config('app.settlement_expires',$1,true),set_config('app.settlement_signature',$2,true)`,[String(expires),sig]);
            const meta={folioId:folio,amount,reference:null,reason,balanceBefore:"100.00",balanceAfter:amount === "10.00" ? "90.00" : "89.00"};
            await writer.query(`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES ($1,$2,$3,'CLOSED_FOLIO_DEBT_PAYMENT_RECORDED','Payment',$4,$5::jsonb,now())`,[randomUUID(),fixture.hotelId,fixture.actor,payment,JSON.stringify(meta)]);
            await writer.query(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","createdAt") VALUES ($1,$2,$3,$4,$5,'COMPLETED',$6,now())`,[payment,fixture.hotelId,folio,fixture.method,amount,fixture.actor]);
            await writer.query("SET CONSTRAINTS ALL IMMEDIATE");
            if (commit) { await writer.query("COMMIT"); committed=true; }
          } finally { if (!committed) await writer.query("ROLLBACK"); }
        };
        await expect(attempt(null,null)).rejects.toThrow(/authorization/i);
        await expect(attempt(claim.expires,"0".repeat(64))).rejects.toThrow(/authorization/i);
        await expect(attempt(claim.expires,signature,"11.00")).rejects.toThrow(/authorization/i);
        await expect(attempt(claim.expires,signature,"10.00","Altered reason")).rejects.toThrow(/authorization/i);
        for (const altered of [{paymentId:randomUUID()}, {hotelId:"another"}, {actorId:"another"}, {folioId:"another"}, {methodId:"another"}, {reference:"altered"}, {idempotencyKey:"changed"}, {requestFingerprint:"changed"}]) {
          await expect(attempt(claim.expires,signSettlement(secret,{...claim,...altered}))).rejects.toThrow(/authorization/i);
        }
        const future={...claim,expires:Math.floor(Date.now()/1000)+60};
        await expect(attempt(future.expires,signSettlement(secret,future))).rejects.toThrow(/authorization/i);
        const expired={...claim,expires:Math.floor(Date.now()/1000)-1};
        await expect(attempt(expired.expires,signSettlement(secret,expired))).rejects.toThrow(/authorization/i);
        await expect(attempt(claim.expires,signature)).resolves.toBeUndefined();
        expect((await admin.query('SELECT count(*)::int AS n FROM "Payment" WHERE id=$1',[payment])).rows[0].n).toBe(0);
        await expect(attempt(claim.expires,signature,"10.00","Authorized test",true)).resolves.toBeUndefined();
        await expect(attempt(claim.expires,signature)).rejects.toThrow();
        const committed=await admin.query(`SELECT (SELECT count(*)::int FROM "Payment" WHERE id=$1) AS payments, (SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=$1) AS audits`,[payment]);
        expect(committed.rows[0]).toEqual({payments:1,audits:1});
      } finally { await writer.end(); }
    } finally { await admin.end(); }
  },30000);
});
