import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readFileSync } from "node:fs";
import { consentBytes, issueConsentResearch } from "@/proposals/financial-engine/actor-capability/consent-issuer.RESEARCH.mjs";

const testKey=Buffer.alloc(32,13);
const user=generateKeyPairSync("ed25519"), attacker=generateKeyPairSync("ed25519");
const publicKey=user.publicKey.export({type:"spki",format:"pem"});
const intent=(txid="123")=>({keyId:"fictional-user-key",exp:Math.floor(Date.now()/1000)+20,nonce:"1234567890abcdef1234567890abcdef",txid,id:"audit-test",hotelId:"hotel-a",action:"PLATFORM_MANUAL_PAYMENT_ACTIVATED",entity:"Subscription",entityId:"subscription-a",metadataCanonical:'{"reason": "Fictional"}',ipAddress:null,createdAtMs:Date.parse("2026-01-01T00:00:00Z")});
const resolveAuthorization=async ({keyId,hotelId,subscriptionId,action}: {keyId:string;hotelId:string;subscriptionId:string;action:string}) => ({actorId:"operator-a",publicKey,active:true,authorized:keyId==="fictional-user-key" && hotelId==="hotel-a" && subscriptionId==="subscription-a" && action==="PLATFORM_MANUAL_PAYMENT_ACTIVATED"});
const issue=(value:ReturnType<typeof intent>,signature=sign(null,consentBytes(value),user.privateKey))=>issueConsentResearch({intent:value,signature,resolveAuthorization,key:testKey});

describe("independent actor consent research (not deployed)",()=>{
  it("derives the actor from registry and rejects changed intents or another user's key",async()=>{
    const claim=intent(), proof=sign(null,consentBytes(claim),user.privateKey);
    expect((await issue(claim,proof)).actorId).toBe("operator-a");
    await expect(issue({...claim,nonce:"ffffffffffffffffffffffffffffffff"},proof)).rejects.toThrow();
    await expect(issue({...claim,txid:"124"},proof)).rejects.toThrow();
    await expect(issue({...claim,metadataCanonical:'{"reason": "Altered"}'},proof)).rejects.toThrow();
    await expect(issue(claim,sign(null,consentBytes(claim),attacker.privateKey))).rejects.toThrow();
    await expect(issue({...claim,hotelId:"hotel-b"})).rejects.toThrow();
    expect(()=>consentBytes({...claim,userId:"operator-b"})).toThrow();
    expect(()=>consentBytes({...claim,action:"OTHER"})).toThrow();
    await expect(issue({...claim,exp:Math.floor(Date.now()/1000)-1})).rejects.toThrow();
  });
  it("refuses inactive, unauthorized or unavailable registry evidence",async()=>{
    const claim=intent(), signature=sign(null,consentBytes(claim),user.privateKey);
    for(const binding of [{actorId:"operator-a",publicKey,active:false,authorized:true},{actorId:"operator-a",publicKey,active:true,authorized:false},null]) {
      await expect(issueConsentResearch({intent:claim,signature,resolveAuthorization:async()=>binding,key:testKey})).rejects.toThrow();
    }
    await expect(issueConsentResearch({intent:claim,signature,resolveAuthorization:async()=>{throw Error("unavailable")},key:testKey})).rejects.toThrow();
  });
  it("issues a user-bound capability that the isolated audit trigger accepts; actor alteration fails",async()=>{
    const db=new PGlite({extensions:{pgcrypto}});
    try {
      await db.exec(`CREATE EXTENSION pgcrypto; CREATE TABLE public."AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp(3) NOT NULL); CREATE ROLE consent_research_runtime NOLOGIN; GRANT USAGE ON SCHEMA public TO consent_research_runtime; GRANT SELECT,INSERT ON public."AuditLog" TO consent_research_runtime;`);
      await db.exec(readFileSync("proposals/financial-engine/actor-capability/audit-guard.RESEARCH.sql","utf8"));
      await db.query(`INSERT INTO audit_actor_research.secret (key) VALUES ($1)`,[testKey]);
      await db.exec("SET SESSION AUTHORIZATION consent_research_runtime; BEGIN");
      const {rows}=await db.query<{txid:string;metadata:string}>(`SELECT txid_current()::text AS txid, ($1::jsonb)::text AS metadata`,['{"reason":"Fictional"}']);
      const claim={...intent(rows[0].txid),metadataCanonical:rows[0].metadata};
      const issued=await issue(claim);
      await db.query(`SELECT set_config('app.audit_exp',$1,true),set_config('app.audit_nonce',$2,true),set_config('app.audit_signature',$3,true)`,[String(claim.exp),claim.nonce,issued.signature]);
      const insert=(actor:string)=>db.query(`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"ipAddress","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`,[claim.id,claim.hotelId,actor,claim.action,claim.entity,claim.entityId,claim.metadataCanonical,claim.ipAddress,new Date(claim.createdAtMs)]);
      await db.exec("SAVEPOINT altered"); await expect(insert("operator-b")).rejects.toMatchObject({code:"42501"}); await db.exec("ROLLBACK TO SAVEPOINT altered");
      await insert(issued.actorId); await db.exec("COMMIT");
      expect((await db.query(`SELECT "userId" FROM "AuditLog"`)).rows).toEqual([{userId:"operator-a"}]);
    } finally { await db.close(); }
  },120_000);
});
