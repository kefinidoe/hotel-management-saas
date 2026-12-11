// Research fixture only. This is not wired to the application or a live database.
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";
import { signAuditResearch } from "@/proposals/financial-engine/actor-capability/audit-signature.RESEARCH.mjs";

const sql = readFileSync("proposals/financial-engine/actor-capability/audit-guard.RESEARCH.sql", "utf8");
const key = Buffer.alloc(32, 7); // Fictional fixture key only.
const createdAt = new Date("2026-01-01T00:00:00.000Z");
type ResearchEvent = { id: string; hotelId: string | null; userId: string | null; action: string; entity: string; entityId: string | null; metadata: {reason: string} | null; ipAddress: string | null; createdAt: Date };
const event: ResearchEvent = { id:"audit-fixture", hotelId:"hotel-a", userId:"manager-a", action:"TEST", entity:"Folio", entityId:"folio-a", metadata:{reason:"Fictional test"}, ipAddress:null, createdAt };
const nonce = "0123456789abcdef0123456789abcdef";

describe("signed audit actor research (not installed)", () => {
  it("rejects unsigned, altered, expired and replayed claims while allowing a bound fictional audit", async () => {
    const db = new PGlite({ extensions: { pgcrypto } });
    try {
      await db.exec(`CREATE EXTENSION pgcrypto;
        CREATE TABLE public."AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp(3) NOT NULL);
        CREATE ROLE audit_research_runtime NOLOGIN;
        GRANT USAGE ON SCHEMA public TO audit_research_runtime;
        GRANT SELECT, INSERT ON public."AuditLog" TO audit_research_runtime;`);
      await db.exec(sql);
      await db.query(`INSERT INTO audit_actor_research.secret (key) VALUES ($1)`, [key]);
      const config = await db.query<{proconfig: string[]}>(`SELECT proconfig FROM pg_proc WHERE oid = 'audit_actor_research.verify_audit_insert()'::regprocedure`);
      expect(config.rows[0].proconfig).toContain("lock_timeout=1s");
      await db.exec(`SET SESSION AUTHORIZATION audit_research_runtime; SET lock_timeout = '5s'`);
      await expect(db.query(`SELECT key FROM audit_actor_research.secret`)).rejects.toMatchObject({code:"42501"});
      const insert = async (value = event) => db.query(`INSERT INTO public."AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"ipAddress","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`, [value.id,value.hotelId,value.userId,value.action,value.entity,value.entityId,value.metadata === null ? null : JSON.stringify(value.metadata),value.ipAddress,value.createdAt]);
      await expect(insert()).rejects.toMatchObject({code:"42501"});
      const beginClaim = async (exp: number, keyNonce=nonce) => {
        await db.exec("BEGIN");
        const row = await db.query<{txid:string; canonical:string}>(`SELECT txid_current()::text AS txid, ($1::jsonb)::text AS canonical`, [JSON.stringify(event.metadata)]);
        const signature = signAuditResearch(key, { exp, nonce:keyNonce, txid:row.rows[0].txid, id:event.id, hotelId:event.hotelId, userId:event.userId, action:event.action, entity:event.entity, entityId:event.entityId, metadataCanonical:row.rows[0].canonical, ipAddress:event.ipAddress, createdAtMs:event.createdAt.getTime() });
        await db.query(`SELECT set_config('app.audit_exp',$1,true),set_config('app.audit_nonce',$2,true),set_config('app.audit_signature',$3,true)`, [String(exp),keyNonce,signature]);
        return signature;
      };
      let exp = Math.floor(Date.now()/1000)+20;
      // A signature must cover every persisted field, not only the actor and
      // metadata. These are independent transactions so one rejection cannot
      // mask another through PostgreSQL's failed-transaction state.
      const alteredEvents = [
        {...event, id:"other-audit"},
        {...event, hotelId:"hotel-b"},
        {...event, hotelId:null},
        {...event, userId:"manager-b"},
        {...event, userId:null},
        {...event, action:"OTHER"},
        {...event, entity:"Payment"},
        {...event, entityId:"folio-b"},
        {...event, entityId:null},
        {...event, metadata:{reason:"Altered"}},
        {...event, metadata:null},
        {...event, ipAddress:"192.0.2.1"},
        {...event, createdAt:new Date(createdAt.getTime()+1)},
      ];
      for (const changed of alteredEvents) {
        exp = Math.floor(Date.now()/1000)+20;
        await beginClaim(exp);
        await expect(insert(changed)).rejects.toMatchObject({code:"42501"});
        await db.exec("ROLLBACK");
      }
      await beginClaim(Math.floor(Date.now()/1000)-1);
      await expect(insert()).rejects.toMatchObject({code:"42501"}); await db.exec("ROLLBACK");
      // A capability issued in an aborted transaction must not work for the
      // exact same event in a subsequent transaction.
      exp = Math.floor(Date.now()/1000)+20;
      const abortedSignature = await beginClaim(exp, "11111111111111111111111111111111");
      await db.exec("ROLLBACK; BEGIN");
      await db.query(`SELECT set_config('app.audit_exp',$1,true),set_config('app.audit_nonce',$2,true),set_config('app.audit_signature',$3,true)`, [String(exp),"11111111111111111111111111111111",abortedSignature]);
      await expect(insert()).rejects.toMatchObject({code:"42501"}); await db.exec("ROLLBACK");
      exp = Math.floor(Date.now()/1000)+20; await beginClaim(exp);
      await insert();
      const timeout = await db.query<{lock_timeout: string}>(`SHOW lock_timeout`);
      expect(timeout.rows[0].lock_timeout).toBe("5s");
      // Even a separately signed, otherwise valid event cannot reuse a nonce.
      const sameTx = await db.query<{txid:string; canonical:string}>(`SELECT txid_current()::text AS txid, ($1::jsonb)::text AS canonical`, [JSON.stringify(event.metadata)]);
      const otherIdSignature = signAuditResearch(key, { exp, nonce, txid:sameTx.rows[0].txid, id:"different-event", hotelId:event.hotelId, userId:event.userId, action:event.action, entity:event.entity, entityId:event.entityId, metadataCanonical:sameTx.rows[0].canonical, ipAddress:event.ipAddress, createdAtMs:event.createdAt.getTime() });
      await db.query(`SELECT set_config('app.audit_signature',$1,true)`, [otherIdSignature]);
      await db.exec("SAVEPOINT repeat_attempt");
      await expect(insert({...event,id:"different-event"})).rejects.toMatchObject({code:"23505"});
      await db.exec("ROLLBACK TO SAVEPOINT repeat_attempt; COMMIT");
      expect((await db.query(`SELECT id FROM public."AuditLog"`)).rows).toHaveLength(1);
    } finally { await db.close(); }
  },120_000);
});
