import { PrismaClient } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { signReversal, signCorrection, signCheckout } from "@/proposals/financial-engine/actor-capability/settlement-signature.mjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state=vi.hoisted(() => ({ db:null as any, tenant:{hotelId:"",userId:"",role:"MANAGER"} }));
vi.mock("@/lib/prisma", () => ({prisma:state.db}));
vi.mock("@/lib/authz", () => ({getTenantFromRoute:async()=>state.tenant, requireRole:(role:string, allowed:string[])=>allowed.includes(role)?null:new Response("Forbidden",{status:403}), requireModule:async()=>null, ROLE_GROUPS:{GUEST_STAYS:["HOTEL_OWNER","HOTEL_ADMIN","MANAGER","RECEPTIONIST"],ACCOMMODATION_PAYMENTS:["HOTEL_OWNER","HOTEL_ADMIN","MANAGER"],MANAGEMENT:["HOTEL_OWNER","HOTEL_ADMIN","MANAGER"]}}));
const enabled=process.env.LOCAL_FINANCIAL_CAPABILITY_PROBE==="capabilities";
let admin:PrismaClient, writer:PrismaClient, POST:typeof import("@/app/api/payments/route").POST, REVERSE:typeof import("@/app/api/payments/[id]/reverse/route").POST, CORRECT:typeof import("@/lib/closed-folio-adjustment-handler").proposedAdjustmentPost, CHECKOUT:typeof import("@/lib/stay-service").executeCheckOut;
let fixture:{hotelId:string;guestId:string;actorId:string;role:string;methodId:string};
let signingKey:string;
beforeAll(async()=>{
  if (!enabled) return;
  admin=new PrismaClient({datasources:{db:{url:"postgresql://postgres@127.0.0.1:55444/hotel_saas_test_capabilities"}}});
  const info=await admin.$queryRaw<Array<{dir:string;db:string}>>`SELECT current_setting('data_directory') AS dir,current_database() AS db`;
  if(info.length!==1 || path.resolve(info[0].dir)!==path.resolve(".cache/verification/data") || info[0].db!=="hotel_saas_test_capabilities") throw new Error("Refusing non-disposable database");
  const rows=await admin.$queryRaw<Array<typeof fixture>>`SELECT g."hotelId",g.id AS "guestId",m."userId" AS "actorId",m.role::text AS role,pm.id AS "methodId" FROM "Guest" g JOIN "HotelMembership" m ON m."hotelId"=g."hotelId" AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER') JOIN "User" u ON u.id=m."userId" AND u."isActive" JOIN "PaymentMethod" pm ON pm."hotelId"=g."hotelId" AND pm."isActive" LIMIT 1`;
  if(rows.length!==1) throw new Error("Missing disposable fixture"); fixture=rows[0];
  signingKey=randomBytes(32).toString("hex");
  await admin.$executeRaw`INSERT INTO financial_capability_private.key_material(id,secret) VALUES (true,decode(${signingKey},'hex')) ON CONFLICT(id) DO UPDATE SET secret=EXCLUDED.secret`;
  writer=new PrismaClient({datasources:{db:{url:"postgresql://financial_capability_test_login@127.0.0.1:55444/hotel_saas_test_capabilities"}}});
  state.db=writer; state.tenant={hotelId:fixture.hotelId,userId:fixture.actorId,role:fixture.role};
  vi.stubEnv("NEXTAUTH_URL","http://localhost:3000"); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED","false");
  vi.stubEnv("FINANCIAL_SETTLEMENT_CAPABILITY_REQUIRED","true"); vi.stubEnv("FINANCIAL_REVERSAL_CAPABILITY_REQUIRED","true"); vi.stubEnv("FINANCIAL_CORRECTION_CAPABILITY_REQUIRED","true"); vi.stubEnv("FINANCIAL_CHECKOUT_CAPABILITY_REQUIRED","true"); vi.stubEnv("FINANCIAL_SETTLEMENT_SIGNING_KEY",signingKey);
  ({POST}=await import("@/app/api/payments/route")); ({POST:REVERSE}=await import("@/app/api/payments/[id]/reverse/route")); ({proposedAdjustmentPost:CORRECT}=await import("@/lib/closed-folio-adjustment-handler")); ({executeCheckOut:CHECKOUT}=await import("@/lib/stay-service"));
},30000);
afterAll(async()=>{vi.unstubAllEnvs(); if(writer) await writer.$disconnect(); if(admin) await admin.$disconnect();});
async function closedFolio() {
  const id=randomUUID();
  await admin.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES (${id},${fixture.hotelId},${fixture.guestId},false,now(),now())`;
  await admin.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${randomUUID()},${id},'ROOM_CHARGE','Route capability fixture',1,100,0,100,now())`;
  await admin.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${id}`; return id;
}
function request(folioId:string,key:string){ return new Request("http://localhost/api/payments",{method:"POST",headers:{"content-type":"application/json","idempotency-key":key},body:JSON.stringify({folioId,paymentMethodId:fixture.methodId,amount:40,closedFolioSettlement:{reason:"Late payment"}})}); }
describe.skipIf(!enabled)("signed settlement route prototype on migrated PostgreSQL",()=>{
  it("commits and replays the actual route with the restricted runtime role",async()=>{
    const f=await closedFolio(), key=randomUUID();
    const result=await POST(request(f,key)); expect(result.status).toBe(201);
    const payment=await result.json(); const replay=await POST(request(f,key)); expect(replay.status).toBe(201); expect((await replay.json()).id).toBe(payment.id);
    const rows=await admin.$queryRaw<Array<{p:number;a:number}>>`SELECT (SELECT count(*)::int FROM "Payment" WHERE "folioId"=${f}) p,(SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=${payment.id}) a`;
    expect(rows[0]).toEqual({p:1,a:1});
  },30000);
  it("fails closed with absent signing key or disabled verifier, leaving no audit or payment",async()=>{
    const f=await closedFolio(); vi.stubEnv("FINANCIAL_SETTLEMENT_SIGNING_KEY","");
    try { const result=await POST(request(f,randomUUID())); expect(result.status).toBe(503); } finally {vi.stubEnv("FINANCIAL_SETTLEMENT_SIGNING_KEY",signingKey);}
    await admin.$executeRaw`ALTER TABLE "Payment" DISABLE TRIGGER "Payment_01_signed_settlement_prototype"`;
    try { const result=await POST(request(f,randomUUID())); expect(result.status).toBe(503); }
    finally { await admin.$executeRaw`ALTER TABLE "Payment" ENABLE TRIGGER "Payment_01_signed_settlement_prototype"`; }
    const rows=await admin.$queryRaw<Array<{p:number;a:number}>>`SELECT (SELECT count(*)::int FROM "Payment" WHERE "folioId"=${f}) p,(SELECT count(*)::int FROM "AuditLog" WHERE metadata->>'folioId'=${f}) a`;
    expect(rows[0]).toEqual({p:0,a:0});
  },30000);
});

async function paidFolio() {
  const folio=randomUUID(), payment=randomUUID();
  await admin.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES (${folio},${fixture.hotelId},${fixture.guestId},false,now(),now())`;
  await admin.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${randomUUID()},${folio},'ROOM_CHARGE','Reversal fixture',1,100,0,100,now())`;
  await admin.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","createdAt") VALUES (${payment},${fixture.hotelId},${folio},${fixture.methodId},40,'COMPLETED',${fixture.actorId},now())`;
  await admin.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${folio}`;
  return {folio,payment};
}
function reverseRequest(key:string) { return new Request("http://localhost/api/payments/test/reverse",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({reason:"Reversal test",idempotencyKey:key})}); }
describe.skipIf(!enabled)("signed reversal route prototype on migrated PostgreSQL",()=>{
  it("rejects an unsigned direct writer, commits the signed route, and replays without duplication",async()=>{
    const {folio,payment}=await paidFolio(), key=randomUUID();
    await expect(writer.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","reversalOfId","reversalReason","createdAt") VALUES (${randomUUID()},${fixture.hotelId},${folio},${fixture.methodId},-40,'COMPLETED',${fixture.actorId},${payment},'Reversal test',now())`).rejects.toThrow();
    const first=await REVERSE(reverseRequest(key),{params:Promise.resolve({id:payment})}); expect(first.status).toBe(201);
    const result=await first.json(); const again=await REVERSE(reverseRequest(key),{params:Promise.resolve({id:payment})}); expect(again.status).toBe(200); expect((await again.json()).id).toBe(result.id);
    const rows=await admin.$queryRaw<Array<{p:number;a:number}>>`SELECT (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId"=${payment}) p,(SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=${result.id}) a`;
    expect(rows[0]).toEqual({p:1,a:1});
  },30000);
  it("rejects expired, forged and altered reversal capabilities",async()=>{
    const {folio,payment}=await paidFolio(), id=randomUUID();
    const claim={paymentId:id,hotelId:fixture.hotelId,actorId:fixture.actorId,folioId:folio,methodId:fixture.methodId,amount:"-40.00",originalId:payment,reason:"Reversal test",idempotencyKey:null,requestFingerprint:null,expires:Math.floor(Date.now()/1000)+20};
    const attempt=async(expires:number,signature:string)=>writer.$transaction(async tx=>{
      await tx.$queryRaw`SELECT set_config('app.reversal_expires',${String(expires)},true),set_config('app.reversal_signature',${signature},true)`;
      await tx.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","reversalOfId","reversalReason","createdAt") VALUES (${id},${fixture.hotelId},${folio},${fixture.methodId},-40,'COMPLETED',${fixture.actorId},${payment},'Reversal test',now())`;
    });
    await expect(attempt(claim.expires,"0".repeat(64))).rejects.toThrow();
    for (const altered of [{paymentId:randomUUID()},{hotelId:"other"},{actorId:"other"},{folioId:"other"},{methodId:"other"},{amount:"-39.00"},{originalId:randomUUID()},{reason:"Wrong reason"},{idempotencyKey:"other"},{requestFingerprint:"other"}]) {
      await expect(attempt(claim.expires,signReversal(Buffer.from(signingKey,"hex"),{...claim,...altered}))).rejects.toThrow();
    }
    const expired={...claim,expires:Math.floor(Date.now()/1000)-1};
    await expect(attempt(expired.expires,signReversal(Buffer.from(signingKey,"hex"),expired))).rejects.toThrow();
    const rows=await admin.$queryRaw<Array<{n:number}>>`SELECT count(*)::int AS n FROM "Payment" WHERE id=${id}`; expect(rows[0].n).toBe(0);
  },30000);
  it("blocks a disabled reversal verifier and rolls back",async()=>{
    const {folio,payment}=await paidFolio();
    await admin.$executeRaw`ALTER TABLE "Payment" DISABLE TRIGGER "Payment_02_signed_reversal_prototype"`;
    try { const result=await REVERSE(reverseRequest(randomUUID()),{params:Promise.resolve({id:payment})}); expect(result.status).toBe(503); }
    finally { await admin.$executeRaw`ALTER TABLE "Payment" ENABLE TRIGGER "Payment_02_signed_reversal_prototype"`; }
    const rows=await admin.$queryRaw<Array<{p:number;a:number}>>`SELECT (SELECT count(*)::int FROM "Payment" WHERE "reversalOfId"=${payment}) p,(SELECT count(*)::int FROM "AuditLog" WHERE metadata->>'folioId'=${folio} AND action='PAYMENT_REVERSED') a`;
    expect(rows[0]).toEqual({p:0,a:0});
  },30000);
});

async function correctableFolio() {
  const folio=randomUUID(), source=randomUUID();
  await admin.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed","createdAt","updatedAt") VALUES (${folio},${fixture.hotelId},${fixture.guestId},false,now(),now())`;
  await admin.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${source},${folio},'ROOM_CHARGE','Correction fixture',1,100,0,100,now())`;
  await admin.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${folio}`; return {folio,source};
}
function correctionRequest(source:string,key:string) { return new Request("http://localhost:3000/api/folios/test/adjustments",{method:"POST",headers:{"content-type":"application/json","origin":"http://localhost:3000","idempotency-key":key,"x-expected-hotel-id":fixture.hotelId,"x-expected-actor-id":fixture.actorId},body:JSON.stringify({sourceItemId:source,direction:"REDUCE_DEBT",amount:"10.00",reason:"Correction test"})}); }
describe.skipIf(!enabled)("signed correction route prototype on migrated PostgreSQL",()=>{
  it("rejects unsigned and altered direct writes, then commits and replays the signed route",async()=>{
    const {folio,source}=await correctableFolio(), id=randomUUID(), posting=randomUUID(), key=randomUUID();
    const claim={correctionId:id,hotelId:fixture.hotelId,actorId:fixture.actorId,folioId:folio,sourceId:source,postingId:posting,amount:"-10.00",reason:"Correction test",idempotencyKey:key,requestFingerprint:"test-fingerprint",expires:Math.floor(Date.now()/1000)+20};
    const attempt=async(expires:number|null,signature:string|null)=>writer.$transaction(async tx=>{
      if(expires!==null) await tx.$queryRaw`SELECT set_config('app.correction_expires',${String(expires)},true),set_config('app.correction_signature',${signature},true)`;
      await tx.$executeRaw`INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint") VALUES (${id},${fixture.hotelId},${folio},${source},${posting},-10,'Correction test',${fixture.actorId},${key},'test-fingerprint')`;
    });
    await expect(attempt(null,null)).rejects.toThrow();
    for(const altered of [{correctionId:randomUUID()},{hotelId:"other"},{actorId:"other"},{folioId:"other"},{sourceId:"other"},{postingId:"other"},{amount:"-9.00"},{reason:"Wrong reason"},{idempotencyKey:"other"},{requestFingerprint:"other"}])
      await expect(attempt(claim.expires,signCorrection(Buffer.from(signingKey,"hex"),{...claim,...altered}))).rejects.toThrow();
    const expired={...claim,expires:Math.floor(Date.now()/1000)-1}; await expect(attempt(expired.expires,signCorrection(Buffer.from(signingKey,"hex"),expired))).rejects.toThrow();
    const first=await CORRECT(correctionRequest(source,key),{params:Promise.resolve({id:folio})}); expect(first.status).toBe(201);
    const result=await first.json(); const again=await CORRECT(correctionRequest(source,key),{params:Promise.resolve({id:folio})}); expect(again.status).toBe(200); expect((await again.json()).id).toBe(result.id);
    const rows=await admin.$queryRaw<Array<{p:number;a:number}>>`SELECT (SELECT count(*)::int FROM "FolioAdjustment" WHERE "folioId"=${folio}) p,(SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=${result.id}) a`; expect(rows[0]).toEqual({p:1,a:1});
  },30000);
  it("fails closed with a disabled verifier and commits no correction",async()=>{
    const {folio,source}=await correctableFolio();
    await admin.$executeRaw`ALTER TABLE "FolioAdjustment" DISABLE TRIGGER "FolioAdjustment_01_signed_correction_prototype"`;
    try { expect((await CORRECT(correctionRequest(source,randomUUID()),{params:Promise.resolve({id:folio})})).status).toBe(503); }
    finally { await admin.$executeRaw`ALTER TABLE "FolioAdjustment" ENABLE TRIGGER "FolioAdjustment_01_signed_correction_prototype"`; }
    const rows=await admin.$queryRaw<Array<{n:number}>>`SELECT count(*)::int n FROM "FolioAdjustment" WHERE "folioId"=${folio}`; expect(rows[0].n).toBe(0);
  },30000);
});

async function checkoutFixture() {
  const reservation=randomUUID(), folio=randomUUID();
  await admin.$executeRaw`INSERT INTO "Reservation" (id,"hotelId",code,"guestId","checkInDate","checkOutDate",status,source,adults,children,"createdById","createdAt","updatedAt") VALUES (${reservation},${fixture.hotelId},${randomUUID()},${fixture.guestId},now(),now()+interval '1 day','CHECKED_IN','WALK_IN',1,0,${fixture.actorId},now(),now())`;
  await admin.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed","createdAt","updatedAt") VALUES (${folio},${fixture.hotelId},${fixture.guestId},${reservation},false,now(),now())`;
  return {reservation,folio};
}
describe.skipIf(!enabled)("signed checkout prototype on migrated PostgreSQL",()=>{
  it("accepts a reviewed manager checkout with debt across two folios and rejects a disabled verifier",async()=>{
    const {reservation,folio}=await checkoutFixture(), another=randomUUID();
    await admin.$executeRaw`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId","isClosed","createdAt","updatedAt") VALUES (${another},${fixture.hotelId},${fixture.guestId},${reservation},false,now(),now())`;
    await admin.$executeRaw`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total,"createdAt") VALUES (${randomUUID()},${another},'ROOM_CHARGE','Outstanding',1,30,0,30,now())`;
    const {folioFinancialFingerprint,financialChargeSelect,financialPaymentSelect}=await import("@/lib/folio-financial-snapshot");
    const reviews=await admin.folio.findMany({where:{id:{in:[folio,another]}},include:{items:{select:financialChargeSelect},payments:{select:financialPaymentSelect}}});
    const expectedFolioBalances=reviews.map(f=>({folioId:f.id,balance:f.id===another?"30.00":"0.00",fingerprint:folioFinancialFingerprint(f)}));
    const options={reservationId:reservation,requestKey:randomUUID(),allowOutstandingBalance:true,overrideReason:"Manager accepts debt",expectedFolioBalances};
    await admin.$executeRaw`ALTER TABLE "Reservation" DISABLE TRIGGER "Reservation_signed_checkout_prototype"`;
    try { await expect(CHECKOUT(state.tenant as any,options)).rejects.toThrow(/authorization/i); }
    finally { await admin.$executeRaw`ALTER TABLE "Reservation" ENABLE TRIGGER "Reservation_signed_checkout_prototype"`; }
    const prior=await admin.$queryRaw<Array<{status:string;closed:number;audits:number}>>`SELECT status::text AS status,(SELECT count(*)::int FROM "Folio" WHERE "reservationId"=${reservation} AND "isClosed") AS closed,(SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=${reservation}) AS audits FROM "Reservation" WHERE id=${reservation}`;
    expect(prior[0]).toEqual({status:"CHECKED_IN",closed:0,audits:0});
    const result=await CHECKOUT(state.tenant as any,options); expect(result).toMatchObject({reservationId:reservation,balance:30,replay:false});
  },30000);
  it("rejects forged and modified checkout claims and accepts the actual checkout service",async()=>{
    const {reservation,folio}=await checkoutFixture();
    const claim={reservationId:reservation,hotelId:fixture.hotelId,actorId:fixture.actorId,action:"CHECK_OUT",balances:[{folioId:folio,balance:"0.00",wasClosed:false}],reason:null,idempotencyKey:null,requestFingerprint:null,expires:Math.floor(Date.now()/1000)+20};
    const attempt=async(expires:number|null,signature:string|null)=>writer.$transaction(async tx=>{
      if(expires!==null) await tx.$queryRaw`SELECT set_config('app.checkout_expires',${String(expires)},true),set_config('app.checkout_signature',${signature},true)`;
      await tx.$executeRaw`UPDATE "Folio" SET "isClosed"=true WHERE id=${folio}`;
      await tx.$executeRaw`UPDATE "Reservation" SET status='CHECKED_OUT' WHERE id=${reservation}`;
      const metadata=JSON.stringify({acknowledgedBy:fixture.actorId,balance:0,folioBalances:claim.balances});
      await tx.$executeRaw`INSERT INTO "AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"createdAt") VALUES (${randomUUID()},${fixture.hotelId},${fixture.actorId},'CHECK_OUT','Reservation',${reservation},${metadata}::jsonb,now())`;
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
      throw new Error("Unexpected authorized commit");
    });
    await expect(attempt(null,null)).rejects.toThrow(/authorization/i);
    for(const altered of [{reservationId:randomUUID()},{hotelId:"other"},{actorId:"other"},{action:"CHECK_OUT_WITH_BALANCE"},{balances:[{folioId:folio,balance:"1.00",wasClosed:false}]},{balances:[{folioId:folio,balance:"0.00",wasClosed:true}]},{reason:"other"},{idempotencyKey:"other"},{requestFingerprint:"other"}])
      await expect(attempt(claim.expires,signCheckout(Buffer.from(signingKey,"hex"),{...claim,...altered}))).rejects.toThrow(/authorization/i);
    const expired={...claim,expires:Math.floor(Date.now()/1000)-1}; await expect(attempt(expired.expires,signCheckout(Buffer.from(signingKey,"hex"),expired))).rejects.toThrow(/authorization/i);
    const {folioFinancialFingerprint,financialChargeSelect,financialPaymentSelect}=await import("@/lib/folio-financial-snapshot");
    const review=await admin.folio.findUniqueOrThrow({where:{id:folio},include:{items:{select:financialChargeSelect},payments:{select:financialPaymentSelect}}});
    const key=randomUUID(); const options={reservationId:reservation,requestKey:key,expectedFolioBalances:[{folioId:folio,balance:"0.00",fingerprint:folioFinancialFingerprint(review)}]};
    const result=await CHECKOUT(state.tenant as any,options); expect(result).toMatchObject({reservationId:reservation,folioId:folio,replay:false});
    const replay=await CHECKOUT(state.tenant as any,options); expect(replay).toMatchObject({reservationId:reservation,folioId:folio,replay:true});
    const rows=await admin.$queryRaw<Array<{status:string;audits:number}>>`SELECT status::text AS status,(SELECT count(*)::int FROM "AuditLog" WHERE "entityId"=${reservation} AND action='CHECK_OUT') AS audits FROM "Reservation" WHERE id=${reservation}`; expect(rows[0]).toEqual({status:"CHECKED_OUT",audits:1});
  },30000);
});
