import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { validInventoryRecoveryResponse } from "@/lib/inventory-recovery-response";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Actual application handlers, native Prisma and handwritten disposable tables.
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", userId: "manager-a", role: "MANAGER" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/notifications", () => ({ syncLowStockAlerts: vi.fn(async () => 0) }));
vi.mock("@/lib/authz", async () => { const { NextResponse } = await import("next/server"); return { getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: state.role }), requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], RESTAURANT_POS: ["MANAGER"] } }; });
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `stock_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let mutationFingerprint: typeof import("@/lib/inventory-idempotency").mutationFingerprint;
let createItem: typeof import("@/app/api/inventory/route").POST;
let purchase: typeof import("@/app/api/purchases/route").POST;
let waste: typeof import("@/app/api/wastage/route").POST;
let adjust: typeof import("@/app/api/inventory/[id]/route").PATCH;
let remove: typeof import("@/app/api/inventory/[id]/route").DELETE;
let createRecipe: typeof import("@/app/api/recipes/route").POST;
let updateRecipe: typeof import("@/app/api/recipes/[id]/route").PATCH;
let deleteRecipe: typeof import("@/app/api/recipes/[id]/route").DELETE;
let chargeToRoom: typeof import("@/app/api/restaurant/charge-to-room/route").POST;
let payNow: typeof import("@/app/api/restaurant/pay-now/route").POST;
let paymentStatus: typeof import("@/app/api/restaurant/payments/status/route").GET;
let deduct: typeof import("@/lib/recipe-stock").deductRecipeStock;
let gate: { acquired: () => void; attempted: () => void; release: Promise<void>; calls: number; target?: "menu" | "inventory" } | null = null;
function instrument(client: PrismaClient): PrismaClient {
  return new Proxy(client, { get(target, prop) {
    if (prop !== "$transaction") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return (fn: (tx: any) => Promise<unknown>, options: unknown) => target.$transaction(async tx => fn(new Proxy(tx, { get(t, key) {
      const model = Reflect.get(t, key, t);
      if (key === "$queryRaw") return async (...args: any[]) => {
        const raw = args[0];
        const sql = Array.isArray(raw) ? raw.join("?") : "";
        const matchInventory = sql.includes('FROM "InventoryItem" WHERE id =');
        const matchMenu = sql.includes('FROM "MenuItem" WHERE id =') || sql.includes('UPDATE "MenuItem" SET name = name');
        if (!gate || (gate.target === "menu" ? !matchMenu : !matchInventory)) return model.apply(t, args);
        const current = gate, order = ++current.calls;
        if (order === 2 && current) current.attempted();
        const result = await model.apply(t, args);
        if (order === 1 && current) { current.acquired(); await current.release; }
        return result;
      };
      if (key !== "inventoryItem") return typeof model === "function" ? model.bind(t) : model;
      return new Proxy(model, { get(m, operation) {
        const value = Reflect.get(m, operation, m);
        if (operation !== "updateMany") return typeof value === "function" ? value.bind(m) : value;
        return async (...args: unknown[]) => {
          const current = gate?.target === "menu" ? null : gate, order = current ? ++current.calls : 0;
          if (order === 2 && current) current.attempted();
          const result = await value.apply(m, args);
          if (order === 1 && current) { current.acquired(); await current.release; }
          return result;
        };
      } });
    } })), options as any);
  } }) as PrismaClient;
}
const purchaseReq = (key: string, amount = 5) => new Request("http://localhost/api/purchases", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ inventoryItemId: "item", supplier: "Supplier", quantity: amount, unitCost: 2 }) });
const wasteReq = (key: string, amount = 6) => new Request("http://localhost/api/wastage", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ inventoryItemId: "item", quantity: amount, reason: "OTHER", accountableName: "Chef" }) });
const adjustReq = (key: string, quantity = 8) => new Request("http://localhost/api/inventory/item", { method: "PATCH", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ newQuantity: quantity, expectedQuantity: 10, expectedVersion: 0 }) });
const params = { params: Promise.resolve({ id: "item" }) };
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const result = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(result[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "StockMovementType" AS ENUM ('PURCHASE','MEAL_SALE','WASTAGE','ADJUSTMENT','OPENING_BALANCE')`,
    `CREATE TYPE "WastageReason" AS ENUM ('SPOILAGE','EXPIRED','BURNT','DAMAGED','PREP_WASTE','OTHER')`,
    `CREATE TABLE "InventoryItem" (id text PRIMARY KEY,"hotelId" text NOT NULL,sku text NOT NULL,name text NOT NULL,category text NOT NULL,unit text NOT NULL,"currentStock" numeric(12,2) NOT NULL,"stockVersion" int NOT NULL DEFAULT 0,"reorderLevel" numeric(12,2) NOT NULL,"costPerUnit" numeric(10,4) NOT NULL,supplier text,"isActive" boolean NOT NULL DEFAULT true,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "MenuItem" (id text PRIMARY KEY,"hotelId" text NOT NULL,name text NOT NULL DEFAULT 'Dish',"categoryId" text NOT NULL DEFAULT 'category',price numeric(10,2) NOT NULL DEFAULT 10,"isActive" boolean NOT NULL DEFAULT true,UNIQUE(id,"hotelId"))`,
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TABLE "Guest" (id text PRIMARY KEY,"hotelId" text NOT NULL,"fullName" text NOT NULL,phone text,email text,"idNumber" text,nationality text,"vehicleRegistration" text,notes text,"isArchived" boolean NOT NULL DEFAULT false,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text NOT NULL,"guestId" text NOT NULL,"reservationId" text,"isClosed" boolean NOT NULL DEFAULT false,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text NOT NULL,type "FolioItemType" NOT NULL,description text NOT NULL,quantity int NOT NULL,"unitPrice" numeric(10,2) NOT NULL,"taxRate" numeric(5,2) NOT NULL,total numeric(10,2) NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY,"hotelId" text NOT NULL,name text NOT NULL,"isActive" boolean NOT NULL DEFAULT true,UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,"paymentMethodId" text NOT NULL,amount numeric(10,2) NOT NULL,reference text,"normalizedReference" text,"reversalOfId" text,"reversalReason" text,"idempotencyKey" text,"requestFingerprint" text,status "PaymentStatus" NOT NULL,"cashierId" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"),UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TYPE "OrderStatus" AS ENUM ('OPEN','PAID','CANCELLED')`,
    `CREATE TABLE "Order" (id text PRIMARY KEY,"hotelId" text NOT NULL,status "OrderStatus" NOT NULL DEFAULT 'PAID',"paymentMethodId" text,"folioId" text,total numeric(10,2) NOT NULL,"idempotencyOperation" text,"idempotencyKey" text,"requestFingerprint" text,"createdAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"),UNIQUE("hotelId","idempotencyOperation","idempotencyKey"))`,
    `CREATE TABLE "OrderItem" (id text PRIMARY KEY,"orderId" text NOT NULL,"hotelId" text NOT NULL,"menuItemId" text,name text NOT NULL,"unitPrice" numeric(10,2) NOT NULL,quantity int NOT NULL,total numeric(10,2) NOT NULL)`,
    `CREATE TABLE "Recipe" (id text PRIMARY KEY,"hotelId" text NOT NULL,"menuItemId" text NOT NULL,portions int NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "RecipeIngredient" (id text PRIMARY KEY,"hotelId" text NOT NULL,"recipeId" text NOT NULL,"inventoryItemId" text NOT NULL,quantity numeric(10,2) NOT NULL)`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "InventoryRequest" (id text PRIMARY KEY,"hotelId" text NOT NULL,operation text NOT NULL,"requestKey" text NOT NULL,fingerprint text NOT NULL,response jsonb NOT NULL,"statusCode" int NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),UNIQUE("hotelId",operation,"requestKey"))`,
    `CREATE TABLE "Purchase" (id text PRIMARY KEY,"hotelId" text NOT NULL,"inventoryItemId" text NOT NULL,supplier text NOT NULL,"invoiceNumber" text,quantity numeric(12,2) NOT NULL,"unitCost" numeric(10,4) NOT NULL,"totalCost" numeric(10,2) NOT NULL,"purchaseDate" timestamp NOT NULL,"createdById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "Wastage" (id text PRIMARY KEY,"hotelId" text NOT NULL,"inventoryItemId" text NOT NULL,quantity numeric(12,2) NOT NULL,reason "WastageReason" NOT NULL,department text,"recordedById" text NOT NULL,"accountableUserId" text,"accountableName" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "StockMovement" (id text PRIMARY KEY,"hotelId" text NOT NULL,"inventoryItemId" text NOT NULL,type "StockMovementType" NOT NULL,quantity numeric(12,2) NOT NULL,"beforeQty" numeric(12,2) NOT NULL,"afterQty" numeric(12,2) NOT NULL,reference text,"userId" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = instrument(db);
  mutationFingerprint = (await import("@/lib/inventory-idempotency")).mutationFingerprint;
  createItem = (await import("@/app/api/inventory/route")).POST;
  purchase = (await import("@/app/api/purchases/route")).POST;
  waste = (await import("@/app/api/wastage/route")).POST;
  adjust = (await import("@/app/api/inventory/[id]/route")).PATCH;
  remove = (await import("@/app/api/inventory/[id]/route")).DELETE;
  createRecipe = (await import("@/app/api/recipes/route")).POST;
  updateRecipe = (await import("@/app/api/recipes/[id]/route")).PATCH;
  deleteRecipe = (await import("@/app/api/recipes/[id]/route")).DELETE;
  chargeToRoom = (await import("@/app/api/restaurant/charge-to-room/route")).POST;
  payNow = (await import("@/app/api/restaurant/pay-now/route")).POST;
  paymentStatus = (await import("@/app/api/restaurant/payments/status/route")).GET;
  deduct = (await import("@/lib/recipe-stock")).deductRecipeStock;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel-a"; state.userId = "manager-a"; state.role = "MANAGER"; gate = null;
  await db.$executeRawUnsafe('TRUNCATE "AuditLog", "OrderItem", "Order", "Payment", "FolioItem", "Folio", "Guest", "PaymentMethod", "InventoryItem", "InventoryRequest", "Purchase", "Wastage", "StockMovement", "MenuItem", "Recipe", "RecipeIngredient"');
  await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" (id,"hotelId",sku,name,category,unit,"currentStock","stockVersion","reorderLevel","costPerUnit","isActive") VALUES ('item','hotel-a','R','Rice','Food','g',10,0,2,1,true)`);
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("native Prisma stock mutations on local handwritten fixture", () => {
  async function race(first: () => Promise<Response>, second: () => Promise<Response>) {
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }); const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const a = first(); await locked; const b = second(); await waiting; release();
    const responses = await Promise.all([a, b]); gate = null; return responses;
  }
  it.each(["purchase", "wastage"])("rolls back %s against NaN stock and permits exact-key retry after repair", async operation => {
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"='NaN' WHERE id='item'`);
    const send = () => operation === "purchase" ? purchase(purchaseReq("nan-stock")) : waste(wasteReq("nan-stock", 2));
    const response = await send(); expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/invalid/i);
    const item = await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } });
    expect(await db.$queryRawUnsafe(`SELECT "currentStock"::text AS stock FROM "InventoryItem" WHERE id='item'`)).toEqual([{ stock: "NaN" }]); expect(item.stockVersion).toBe(0); expect(Number(item.costPerUnit)).toBe(1);
    expect(await db.purchase.count()).toBe(0); expect(await db.wastage.count()).toBe(0);
    expect(await db.stockMovement.count()).toBe(0); expect(await db.inventoryRequest.count()).toBe(0);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=10 WHERE id='item'`);
    expect((await send()).status).toBe(201);
    expect(await db.stockMovement.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(1);
  });
  it("validates actual stock responses and exact replays against saved recovery requests", async () => {
    const openingBody={sku:"OPEN-1",name:"Flour",category:"Food",unit:"g",currentStock:2,reorderLevel:1,costPerUnit:0.125,supplier:null};
    const opening=()=>new Request("http://localhost/api/inventory",{method:"POST",headers:{"content-type":"application/json","idempotency-key":"opening-recovery"},body:JSON.stringify(openingBody)});
    const created=await createItem(opening()); const item=await created.json();
    expect(validInventoryRecoveryResponse("OPENING_BALANCE","/api/inventory",created.status,openingBody,item,"hotel-a","manager-a")).toBe(true);
    const replayCreated=await createItem(opening()); expect(await replayCreated.json()).toEqual(item);
    const ops = [
      {kind:"ADJUSTMENT" as const, path:"/api/inventory/item", make:()=>adjustReq("recovery-adjust"), send:(r:Request)=>adjust(r,params)},
      {kind:"PURCHASE" as const, path:"/api/purchases", make:()=>purchaseReq("recovery-purchase",2), send:(r:Request)=>purchase(r)},
      {kind:"WASTAGE" as const, path:"/api/wastage", make:()=>wasteReq("recovery-waste",1), send:(r:Request)=>waste(r)},
    ];
    for (const op of ops) {
      const req=op.make(), body=await req.clone().json(); const response=await op.send(req); const payload=await response.json();
      expect(validInventoryRecoveryResponse(op.kind,op.path,response.status,body,payload,"hotel-a","manager-a")).toBe(true);
      const replay=await op.send(op.make()); const replayBody=await replay.json();
      expect(validInventoryRecoveryResponse(op.kind,op.path,replay.status,body,replayBody,"hotel-a","manager-a")).toBe(true);
      expect(replayBody).toEqual(payload);
    }
    expect(await db.stockMovement.count()).toBe(4);
  });
  it.each(["purchase", "wastage"])("withholds a new %s replay when backing evidence changes and recovers after repair", async operation => {
    const send = () => operation === "purchase" ? purchase(purchaseReq("evidence-replay",2)) : waste(wasteReq("evidence-replay",2));
    const original=await send(); expect(original.status).toBe(201); const body=await original.json();
    const table=operation === "purchase" ? '"Purchase"' : '"Wastage"';
    await db.$executeRawUnsafe(`UPDATE ${table} SET quantity='NaN' WHERE id=$1`,body.id);
    const corrupt=await send(); expect(corrupt.status).toBe(409); expect((await corrupt.json()).code).toBe("INVENTORY_REPLAY_INCONSISTENT");
    expect(await db.stockMovement.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(1);
    await db.$executeRawUnsafe(`UPDATE ${table} SET quantity=2 WHERE id=$1`,body.id);
    const replay=await send(); expect(replay.status).toBe(201); expect(await replay.json()).toEqual(body);
    expect(await db.stockMovement.count()).toBe(1);
    await db.$executeRawUnsafe(`DELETE FROM ${table} WHERE id=$1`,body.id);
    expect((await send()).status).toBe(409); expect(await db.stockMovement.count()).toBe(1);
  });
  it("preserves legacy purchase replay compatibility and marks new rows with a versioned fingerprint",async()=>{
    const send=()=>purchase(purchaseReq("legacy-evidence",2)); const first=await send(); expect(first.status).toBe(201); const saved=await first.json();
    const entry=await db.inventoryRequest.findFirstOrThrow({where:{requestKey:"legacy-evidence"}}); expect(entry.fingerprint).toMatch(/^inventory-evidence-v1:/);
    const originalBody=await purchaseReq("legacy-evidence",2).json();
    await db.inventoryRequest.update({where:{id:entry.id},data:{fingerprint:mutationFingerprint("manager-a",originalBody)}});
    const replay=await send(); expect(replay.status).toBe(201); expect(await replay.json()).toEqual(saved);
    expect(await db.purchase.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  });
  it.each([0,2])("verifies opening balance replay for quantity %i despite later changes", async quantity => {
    const body={sku:"OPEN-TEST",name:"Beans",category:"Food",unit:"g",currentStock:quantity,reorderLevel:1,costPerUnit:1,supplier:null};
    const send=()=>createItem(new Request("http://localhost/api/inventory",{method:"POST",headers:{"content-type":"application/json","idempotency-key":"opening-proof"},body:JSON.stringify(body)}));
    const first=await send(); expect(first.status).toBe(201); const result=await first.json();
    expect(result.openingMovementId === null).toBe(quantity===0);
    await db.inventoryItem.update({where:{id_hotelId:{id:result.id,hotelId:"hotel-a"}},data:{name:"Updated",currentStock:quantity+10}});
    const replay=await send(); expect(replay.status).toBe(201); expect(await replay.json()).toEqual(result);
    if(quantity) {
      await db.$executeRawUnsafe(`UPDATE "StockMovement" SET quantity='NaN' WHERE id=$1`,result.openingMovementId);
      const invalid=await send(); expect(invalid.status).toBe(409); expect((await invalid.json()).code).toBe("INVENTORY_REPLAY_INCONSISTENT");
      await db.$executeRawUnsafe(`UPDATE "StockMovement" SET quantity=2 WHERE id=$1`,result.openingMovementId);
      expect((await send()).status).toBe(201);
      await db.$executeRawUnsafe(`DELETE FROM "StockMovement" WHERE id=$1`,result.openingMovementId);
      expect((await send()).status).toBe(409);
    } else {
      await db.inventoryItem.update({where:{id_hotelId:{id:result.id,hotelId:"hotel-a"}},data:{sku:"CHANGED"}});
      expect((await send()).status).toBe(409);
    }
    expect(await db.inventoryRequest.count()).toBe(1); expect(await db.inventoryItem.count()).toBe(2);
  });
  it("retains unversioned opening creation replay compatibility", async()=>{
    const body={sku:"LEGACY",name:"Milk",category:"Food",unit:"ml",currentStock:0,reorderLevel:0,costPerUnit:0,supplier:null};
    const send=()=>createItem(new Request("http://localhost/api/inventory",{method:"POST",headers:{"content-type":"application/json","idempotency-key":"legacy-opening"},body:JSON.stringify(body)}));
    const first=await send(); expect(first.status).toBe(201); const result=await first.json();
    const entry=await db.inventoryRequest.findFirstOrThrow({where:{requestKey:"legacy-opening"}});
    await db.inventoryRequest.update({where:{id:entry.id},data:{fingerprint:mutationFingerprint("manager-a",body)}});
    expect(await (await send()).json()).toEqual(result); expect(await db.inventoryItem.count()).toBe(2);
  });
  it("checks stocktake replay against its original movement after subsequent stock activity", async()=>{
    const send=()=>adjust(adjustReq("adjust-evidence",8),params);
    const first=await send(); expect(first.status).toBe(200); const result=await first.json();
    expect((await purchase(purchaseReq("subsequent-purchase",2))).status).toBe(201);
    const replay=await send(); expect(replay.status).toBe(200); expect(await replay.json()).toEqual(result);
    const entry=await db.inventoryRequest.findFirstOrThrow({where:{requestKey:"adjust-evidence"}}); expect(entry.fingerprint).toMatch(/^inventory-evidence-v1:/);
    await db.$executeRawUnsafe(`UPDATE "StockMovement" SET "afterQty"='NaN' WHERE id=$1`,result.movement.id);
    const invalid=await send(); expect(invalid.status).toBe(409); expect((await invalid.json()).code).toBe("INVENTORY_REPLAY_INCONSISTENT");
    expect(await db.stockMovement.count()).toBe(2);
    await db.$executeRawUnsafe(`UPDATE "StockMovement" SET "afterQty"=8 WHERE id=$1`,result.movement.id);
    expect((await send()).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "StockMovement" SET reference='changed' WHERE id=$1`,result.movement.id);
    expect((await send()).status).toBe(409);
    await db.$executeRawUnsafe(`DELETE FROM "StockMovement" WHERE id=$1`,result.movement.id);
    expect((await send()).status).toBe(409); expect(await db.stockMovement.count()).toBe(1);
    const item=await db.inventoryItem.findUniqueOrThrow({where:{id_hotelId:{id:"item",hotelId:"hotel-a"}}});
    expect(item.currentStock.toString()).toBe("10"); expect(item.stockVersion).toBe(2);
  });
  it("retains historical stocktake replay compatibility without inventing evidence",async()=>{
    const send=()=>adjust(adjustReq("legacy-adjust",8),params); const first=await send(); expect(first.status).toBe(200); const saved=await first.json();
    const entry=await db.inventoryRequest.findFirstOrThrow({where:{requestKey:"legacy-adjust"}});
    const body=await adjustReq("legacy-adjust",8).json();
    await db.inventoryRequest.update({where:{id:entry.id},data:{fingerprint:mutationFingerprint("manager-a",{id:"item",body})}});
    const replay=await send(); expect(replay.status).toBe(200); expect(await replay.json()).toEqual(saved); expect(await db.stockMovement.count()).toBe(1);
  });
  it("rejects a changed stored purchase response and keeps inventory unchanged",async()=>{
    const send=()=>purchase(purchaseReq("evidence-response",2)); const first=await send(); expect(first.status).toBe(201);
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response=jsonb_set(response,'{totalCost}','"999"'::jsonb) WHERE "requestKey"='evidence-response'`);
    const replay=await send(); expect(replay.status).toBe(409); expect((await replay.json()).code).toBe("INVENTORY_REPLAY_INCONSISTENT");
    expect(await db.purchase.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  });
  it("validates metadata updates and rejects NaN, atomic operators, malformed stocktakes and context switches", async () => {
    const request = (body: unknown, extra: Record<string, string> = {}) => new Request("http://localhost/api/inventory/item", { method: "PATCH", headers: { "content-type": "application/json", ...extra }, body: JSON.stringify(body) });
    for (const body of [{ costPerUnit: "NaN" }, { reorderLevel: "Infinity" }, { costPerUnit: { set: "NaN" } }, { reorderLevel: -1 }, { costPerUnit: 1.00001 }, { costPerUnit: 1000000 }, { isActive: "false" }, { name: " " }, { supplier: {} }, { newQuantity: true, expectedQuantity: 10, expectedVersion: 0 }, { newQuantity: 8, expectedQuantity: 10, expectedVersion: 0, costPerUnit: 1 }]) {
      expect((await adjust(request(body), params)).status).toBe(400);
    }
    expect((await adjust(request({ name: "Changed" }, { "x-expected-hotel-id": "hotel-b" }), params)).status).toBe(409);
    const before = await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } });
    expect(before.name).toBe("Rice"); expect(Number(before.costPerUnit)).toBe(1); expect(before.stockVersion).toBe(0);
    expect((await adjust(request({ name: " Rice flour ", category: " Food ", reorderLevel: "2.25", costPerUnit: "1.2345", supplier: " Farm ", isActive: true }), params)).status).toBe(200);
    const after = await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } });
    expect(after.name).toBe("Rice flour"); expect(Number(after.reorderLevel)).toBe(2.25); expect(Number(after.costPerUnit)).toBe(1.2345); expect(after.supplier).toBe("Farm");
    expect((await adjust(request({ supplier: null }), params)).status).toBe(200);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).supplier).toBeNull();
  });
  it("edits metadata atomically with audit and recovers its original result without changing stock",async()=>{
    const expected={name:"Rice",category:"Food",supplier:null,reorderLevel:2,costPerUnit:1};
    const data={name:" Rice flour ",category:" Grain ",supplier:" Mill ",reorderLevel:"3.50",costPerUnit:"1.2345"};
    const send=(key="metadata-key",body={expected,data})=>adjust(new Request("http://localhost/api/inventory/item",{method:"PATCH",headers:{"content-type":"application/json","idempotency-key":key,"x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify(body)}),params);
    const {syncLowStockAlerts}=await import("@/lib/notifications");
    vi.mocked(syncLowStockAlerts).mockClear();
    const first=await send(); expect(first.status).toBe(200); expect(syncLowStockAlerts).toHaveBeenCalledTimes(1); expect(syncLowStockAlerts).toHaveBeenCalledWith("hotel-a"); const result=await first.json(); expect(result).toMatchObject({id:"item",name:"Rice flour",category:"Grain",supplier:"Mill",reorderLevel:"3.5",costPerUnit:"1.2345"});
    expect(await db.auditLog.count()).toBe(1); expect(await db.stockMovement.count()).toBe(0);
    expect((await db.inventoryItem.findUniqueOrThrow({where:{id_hotelId:{id:"item",hotelId:"hotel-a"}}})).currentStock.toString()).toBe("10");
    const replay=await send(); expect(replay.status).toBe(200); expect(await replay.json()).toEqual(result); expect(syncLowStockAlerts).toHaveBeenCalledTimes(2);
    expect((await send("metadata-key",{expected,data:{...data,name:"Another"}})).status).toBe(409);
    expect((await send("metadata-other")).status).toBe(409); expect(syncLowStockAlerts).toHaveBeenCalledTimes(2);
    await db.$executeRawUnsafe(`UPDATE "AuditLog" SET "userId"='other' WHERE id=$1`,result.auditId);
    const tampered=await send(); expect(tampered.status).toBe(409); expect((await tampered.json()).code).toBe("INVENTORY_REPLAY_INCONSISTENT");
    await db.$executeRawUnsafe(`UPDATE "AuditLog" SET "userId"='manager-a' WHERE id=$1`,result.auditId);
    expect((await send()).status).toBe(200); expect(await db.auditLog.count()).toBe(1);
  });
  it("rolls back metadata changes when audit fails and detects invalid or stale inputs",async()=>{
    const expected={name:"Rice",category:"Food",supplier:null,reorderLevel:2,costPerUnit:1}; const data={...expected,name:"Flour"};
    const send=()=>adjust(new Request("http://localhost/api/inventory/item",{method:"PATCH",headers:{"content-type":"application/json","idempotency-key":"metadata-failure","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify({expected,data})}),params);
    await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT refuse_metadata CHECK (action <> 'INVENTORY_METADATA_UPDATED')`);
    const log=vi.spyOn(console,"error").mockImplementation(()=>{});
    try { await expect(send()).rejects.toThrow(); expect(await db.inventoryRequest.count()).toBe(0); expect((await db.inventoryItem.findFirstOrThrow()).name).toBe("Rice"); }
    finally { log.mockRestore(); await db.$executeRawUnsafe(`ALTER TABLE "AuditLog" DROP CONSTRAINT refuse_metadata`); }
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "costPerUnit"='NaN' WHERE id='item'`);
    expect((await send()).status).toBe(409); expect(await db.auditLog.count()).toBe(0);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "costPerUnit"=1 WHERE id='item'`);
    expect((await send()).status).toBe(200); expect(await db.auditLog.count()).toBe(1);
  });
  it.each(["purchase-first","edit-first"])("coordinates metadata edits with a concurrent purchase: %s",async order=>{
    const expected={name:"Rice",category:"Food",supplier:null,reorderLevel:2,costPerUnit:1};
    const edit=()=>adjust(new Request("http://localhost/api/inventory/item",{method:"PATCH",headers:{"content-type":"application/json","idempotency-key":"race-metadata","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify({expected,data:{...expected,name:"Flour"}})}),params);
    const buy=()=>purchase(purchaseReq("metadata-purchase",2));
    const [first,second]=order==="purchase-first"?await race(buy,edit):await race(edit,buy);
    expect(first.status).toBe(order==="purchase-first"?201:200); expect(second.status).toBe(order==="purchase-first"?409:201);
    const item=await db.inventoryItem.findFirstOrThrow(); expect(item.name).toBe(order==="purchase-first"?"Rice":"Flour");
    expect(item.currentStock.toString()).toBe("12"); expect(item.costPerUnit.toString()).toBe("2");
    expect(await db.auditLog.count()).toBe(order==="purchase-first"?0:1);
  },15000);
  it("rejects malformed metadata values and mismatched context before writing",async()=>{
    const fields={name:"Rice",category:"Food",supplier:null,reorderLevel:2,costPerUnit:1};
    const send=(data:unknown,headers:Record<string,string>={})=>adjust(new Request("http://localhost/api/inventory/item",{method:"PATCH",headers:{"content-type":"application/json","idempotency-key":"metadata-invalid","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a",...headers},body:JSON.stringify({expected:fields,data})}),params);
    for(const bad of [{...fields,name:" "},{...fields,costPerUnit:"NaN"},{...fields,reorderLevel:-1},{...fields,costPerUnit:1.00001},{...fields,unexpected:true}]) expect((await send(bad)).status).toBe(400);
    expect((await send(fields,{"x-expected-hotel-id":"other"})).status).toBe(409);
    expect(await db.auditLog.count()).toBe(0); expect(await db.inventoryRequest.count()).toBe(0);
  });
  it("serializes competing metadata edits and rejects the stale reviewed snapshot",async()=>{
    const expected={name:"Rice",category:"Food",supplier:null,reorderLevel:2,costPerUnit:1};
    const send=(key:string,name:string)=>adjust(new Request("http://localhost/api/inventory/item",{method:"PATCH",headers:{"content-type":"application/json","idempotency-key":key,"x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify({expected,data:{...expected,name}})}),params);
    const [first,second]=await race(()=>send("edit-first","Flour"),()=>send("edit-second","Maize"));
    expect(first.status).toBe(200); expect(second.status).toBe(409); expect((await db.inventoryItem.findFirstOrThrow()).name).toBe("Flour");
    expect(await db.auditLog.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(1);
  },15000);
  it("prevents two concurrent wastages from consuming more than available", async () => {
    const [a, b] = await race(() => waste(wasteReq("waste-one")), () => waste(wasteReq("waste-two")));
    expect([a.status, b.status]).toEqual([201, 400]);
    const item = await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } });
    expect(Number(item.currentStock)).toBe(4); expect(item.stockVersion).toBe(1);
    expect(await db.wastage.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  }, 15000);
  it.each(["purchase-first", "waste-first"])("keeps a consistent movement chain with %s", async order => {
    const first = order === "purchase-first" ? () => purchase(purchaseReq("purchase-key")) : () => waste(wasteReq("waste-key", 4));
    const second = order === "purchase-first" ? () => waste(wasteReq("waste-key", 4)) : () => purchase(purchaseReq("purchase-key"));
    const results = await race(first, second); expect(results.map(r => r.status)).toEqual([201, 201]);
    const moves = await db.stockMovement.findMany();
    expect(moves).toHaveLength(2);
    const start = moves.find(m => Number(m.beforeQty) === 10)!; const end = moves.find(m => m.id !== start.id)!;
    expect(Number(start.afterQty)).toBe(Number(end.beforeQty)); expect(Number(end.afterQty)).toBe(11);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).stockVersion).toBe(2);
  }, 15000);
  it.each(["meal-first", "wastage-first"])("protects stock between recipe deduction and wastage in %s order", async order => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',6)`);
    const meal = () => state.db.$transaction((tx: any) => deduct(tx, [{ menuItemId: "dish", name: "Meal", quantity: 1, unitPrice: 1 }], "meal", "manager-a", "hotel-a"));
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }); const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = order === "meal-first" ? meal() : waste(wasteReq("waste-key"));
    await locked;
    const second = order === "meal-first" ? waste(wasteReq("waste-key")) : meal();
    await waiting; release();
    const outcomes = await Promise.allSettled([first, second]); gate = null;
    expect(outcomes[0].status).toBe("fulfilled");
    if (order === "meal-first") { expect(outcomes[1].status).toBe("fulfilled"); if (outcomes[1].status === "fulfilled") expect((outcomes[1].value as Response).status).toBe(400); }
    else expect(outcomes[1].status).toBe("rejected");
    const item = await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } });
    expect(Number(item.currentStock)).toBe(4); expect(item.stockVersion).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  }, 15000);
  it("rejects a stale stocktake after a concurrent purchase", async () => {
    const [a, b] = await race(() => purchase(purchaseReq("purchase-key")), () => adjust(adjustReq("adjust-key"), params));
    expect(a.status).toBe(201); expect(b.status).toBe(409);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(15);
    expect(await db.stockMovement.count()).toBe(1);
  }, 15000);
  it("replays one keyed purchase exactly and rejects a changed request or actor", async () => {
    const [a, b] = await Promise.all([purchase(purchaseReq("same-key")), purchase(purchaseReq("same-key"))]);
    expect(a.status).toBe(201); expect(b.status).toBe(201); expect(await a.json()).toEqual(await b.json());
    expect((await purchase(purchaseReq("same-key", 4))).status).toBe(409);
    state.userId = "manager-b"; expect((await purchase(purchaseReq("same-key"))).status).toBe(409);
    expect(await db.purchase.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(1);
  });
  it("rolls stock and purchase back when the movement fails, then allows retry", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "StockMovement" ADD CONSTRAINT fixture_fail CHECK (type <> 'PURCHASE')`);
    try { await expect(purchase(purchaseReq("purchase-key"))).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "StockMovement" DROP CONSTRAINT fixture_fail'); }
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(10);
    expect(await db.purchase.count()).toBe(0); expect(await db.inventoryRequest.count()).toBe(0);
    expect((await purchase(purchaseReq("purchase-key"))).status).toBe(201);
  });
  it("rejects new stock writes and recipe consumption for inactive items", async () => {
    await db.inventoryItem.update({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } }, data: { isActive: false } });
    expect((await purchase(purchaseReq("inactive-purchase"))).status).toBe(409);
    expect((await waste(wasteReq("inactive-waste"))).status).toBe(409);
    expect((await adjust(adjustReq("inactive-adjust"), params)).status).toBe(409);
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    await expect(db.$transaction(tx => deduct(tx, [{ menuItemId: "dish", name: "Meal", quantity: 1, unitPrice: 1 }], "meal", "manager-a", "hotel-a"))).rejects.toThrow(/inactive/);
    expect(await db.stockMovement.count()).toBe(0);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(10);
  });
  it("replays a previously committed purchase after deactivation without another movement", async () => {
    const original = await purchase(purchaseReq("before-inactive"));
    const body = await original.json();
    await db.inventoryItem.update({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } }, data: { isActive: false } });
    const replay = await purchase(purchaseReq("before-inactive"));
    expect(replay.status).toBe(201); expect(await replay.json()).toEqual(body);
    expect(await db.purchase.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  });
  it.each(["deactivate-first", "purchase-first"])("serializes purchase and item deactivation: %s", async order => {
    const deactivate = () => state.db.$transaction(async (tx: any) => { await tx.inventoryItem.updateMany({ where: { id: "item", hotelId: "hotel-a" }, data: { isActive: false } }); return new Response(null, { status: 200 }); });
    const buy = () => purchase(purchaseReq("race-inactive"));
    const [first, second] = await race(order === "deactivate-first" ? deactivate : buy, order === "deactivate-first" ? buy : deactivate);
    expect([first.status, second.status]).toEqual(order === "deactivate-first" ? [200, 409] : [201, 200]);
    expect(await db.purchase.count()).toBe(order === "deactivate-first" ? 0 : 1);
    expect(await db.stockMovement.count()).toBe(order === "deactivate-first" ? 0 : 1);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).isActive).toBe(false);
  }, 15000);
  it.each(["wastage", "stocktake"])("rejects %s waiting behind deactivation", async operation => {
    const deactivate = () => state.db.$transaction(async (tx: any) => { await tx.inventoryItem.updateMany({ where: { id: "item", hotelId: "hotel-a" }, data: { isActive: false } }); return new Response(null, { status: 200 }); });
    const mutate = operation === "wastage" ? () => waste(wasteReq("race-waste", 2)) : () => adjust(adjustReq("race-adjust"), params);
    const results = await race(deactivate, mutate);
    expect(results.map(response => response.status)).toEqual([200, 409]);
    expect(await db.stockMovement.count()).toBe(0);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(10);
  }, 15000);
  it("rolls back recipe consumption waiting behind deactivation", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const deactivation = state.db.$transaction((tx: any) => tx.inventoryItem.updateMany({ where: { id: "item", hotelId: "hotel-a" }, data: { isActive: false } }));
    await locked;
    const meal = state.db.$transaction((tx: any) => deduct(tx, [{ menuItemId: "dish", name: "Meal", quantity: 1, unitPrice: 1 }], "meal", "manager-a", "hotel-a"));
    await waiting; release();
    const outcomes = await Promise.allSettled([deactivation, meal]); gate = null;
    expect(outcomes[0].status).toBe("fulfilled"); expect(outcomes[1].status).toBe("rejected");
    expect(await db.stockMovement.count()).toBe(0);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(10);
  }, 15000);
  it.each(["deleted", "deactivated"])("recovers an actor-bound %s removal without repeating it", async mode => {
    if(mode==="deactivated") expect((await purchase(purchaseReq("prior-purchase",2))).status).toBe(201);
    const version=mode==="deactivated"?1:0;
    const request=(user="manager-a",sku="R",v=version)=>new Request("http://localhost/api/inventory/item",{method:"DELETE",headers:{"content-type":"application/json","idempotency-key":"remove-1","x-expected-hotel-id":"hotel-a","x-expected-actor-id":user},body:JSON.stringify({expectedSku:sku,expectedStockVersion:v})});
    const [a,b]=await Promise.all([remove(request(),params),remove(request(),params)]);
    expect(a.status).toBe(200); expect(b.status).toBe(200); expect(await a.json()).toEqual({id:"item",mode}); expect(await b.json()).toEqual({id:"item",mode});
    expect((await remove(request("manager-a","other"),params)).status).toBe(409);
    state.userId="other-manager"; expect((await remove(request("other-manager"),params)).status).toBe(409);
    state.userId="manager-a";
    expect(await db.inventoryRequest.count({where:{operation:"INVENTORY_REMOVE"}})).toBe(1);
    if(mode==="deactivated") expect((await db.inventoryItem.findUniqueOrThrow({where:{id_hotelId:{id:"item",hotelId:"hotel-a"}}})).isActive).toBe(false);
    else expect(await db.inventoryItem.count()).toBe(0);
  });
  it("refuses a stale or malformed keyed removal without recording an outcome",async()=>{
    const make=(body:unknown,headers:Record<string,string>={})=>new Request("http://localhost/api/inventory/item",{method:"DELETE",headers:{"content-type":"application/json","idempotency-key":"remove-check","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a",...headers},body:JSON.stringify(body)});
    for(const body of [{expectedSku:"other",expectedStockVersion:0},{expectedSku:"R",expectedStockVersion:2}]) expect((await remove(make(body),params)).status).toBe(409);
    for(const body of [{expectedSku:"R",expectedStockVersion:-1},{expectedSku:"R",expectedStockVersion:0,extra:true}]) expect((await remove(make(body),params)).status).toBe(400);
    expect((await remove(make({expectedSku:"R",expectedStockVersion:0},{"x-expected-actor-id":"other"}),params)).status).toBe(409);
    expect(await db.inventoryRequest.count()).toBe(0); expect(await db.inventoryItem.count()).toBe(1);
  });
  it.each(["writer-first","removal-first"])("coordinates keyed removal with concurrent purchase: %s", async order => {
    const del=()=>remove(new Request("http://localhost/api/inventory/item",{method:"DELETE",headers:{"content-type":"application/json","idempotency-key":"race-removal","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify({expectedSku:"R",expectedStockVersion:0})}),params);
    const buy=()=>purchase(purchaseReq("race-purchase",2));
    const [first,second]=order==="writer-first"?await race(buy,del):await race(del,buy);
    expect(first.status).toBe(order==="writer-first"?201:200);
    expect(second.status).toBe(order==="writer-first"?409:404);
    expect(await db.inventoryRequest.count({where:{operation:"INVENTORY_REMOVE"}})).toBe(order==="writer-first"?0:1);
    expect(await db.stockMovement.count()).toBe(order==="writer-first"?1:0);
  },15000);
  it("rolls back keyed removal if its recovery record cannot be stored, then permits retry",async()=>{
    const send=()=>remove(new Request("http://localhost/api/inventory/item",{method:"DELETE",headers:{"content-type":"application/json","idempotency-key":"fail-removal","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify({expectedSku:"R",expectedStockVersion:0})}),params);
    await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" ADD CONSTRAINT fixture_reject_removal CHECK (operation <> 'INVENTORY_REMOVE')`);
    try { await expect(send()).rejects.toThrow(); expect(await db.inventoryItem.count()).toBe(1); expect(await db.inventoryRequest.count()).toBe(0); }
    finally { await db.$executeRawUnsafe(`ALTER TABLE "InventoryRequest" DROP CONSTRAINT fixture_reject_removal`); }
    const response=await send(); expect(response.status).toBe(200); expect((await response.json()).mode).toBe("deleted");
    expect(await db.inventoryItem.count()).toBe(0); expect(await db.inventoryRequest.count()).toBe(1);
  });
  it("withholds a malformed saved keyed removal result",async()=>{
    const send=()=>remove(new Request("http://localhost/api/inventory/item",{method:"DELETE",headers:{"content-type":"application/json","idempotency-key":"tamper-removal","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify({expectedSku:"R",expectedStockVersion:0})}),params);
    expect((await send()).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "InventoryRequest" SET response='{"id":"other","mode":"deleted"}'::jsonb WHERE "requestKey"='tamper-removal'`);
    const retry=await send(); expect(retry.status).toBe(409); expect((await retry.json()).code).toBe("INVENTORY_REPLAY_INCONSISTENT");
    expect(await db.inventoryItem.count()).toBe(0);
  });
  it("rejects a keyed removal when a purchase changed the reviewed version",async()=>{
    expect((await purchase(purchaseReq("before-remove",2))).status).toBe(201);
    const req=new Request("http://localhost/api/inventory/item",{method:"DELETE",headers:{"content-type":"application/json","idempotency-key":"remove-stale","x-expected-hotel-id":"hotel-a","x-expected-actor-id":"manager-a"},body:JSON.stringify({expectedSku:"R",expectedStockVersion:0})});
    expect((await remove(req,params)).status).toBe(409);
    expect(await db.inventoryRequest.count({where:{operation:"INVENTORY_REMOVE"}})).toBe(0);
    expect((await db.inventoryItem.findUniqueOrThrow({where:{id_hotelId:{id:"item",hotelId:"hotel-a"}}})).isActive).toBe(true);
  });
  it("preserves recipe references on removal and rejects stale or foreign context", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    const request = (headers: Record<string, string> = {}) => new Request("http://localhost/api/inventory/item", { method: "DELETE", headers });
    expect((await remove(request({ "x-expected-hotel-id": "hotel-b" }), params)).status).toBe(409);
    state.hotelId = "hotel-b"; expect((await remove(request(), params)).status).toBe(404); state.hotelId = "hotel-a";
    expect((await (await remove(request(), params)).json()).mode).toBe("deactivated");
    expect(await db.recipeIngredient.count()).toBe(1);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).isActive).toBe(false);
  });
  it.each(["writer-first", "delete-first"])("coordinates purchase and actual inventory removal: %s", async order => {
    const del = () => remove(new Request("http://localhost/api/inventory/item", { method: "DELETE" }), params);
    const buy = () => purchase(purchaseReq("remove-race"));
    const [first, second] = await race(order === "writer-first" ? buy : del, order === "writer-first" ? del : buy);
    expect([first.status, second.status]).toEqual(order === "writer-first" ? [201, 200] : [200, 404]);
    const deletion = order === "writer-first" ? second : first;
    expect((await deletion.json()).mode).toBe(order === "writer-first" ? "deactivated" : "deleted");
    const item = await db.inventoryItem.findUnique({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } });
    if (order === "writer-first") { expect(item?.isActive).toBe(false); expect(await db.purchase.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1); }
    else { expect(item).toBeNull(); expect(await db.purchase.count()).toBe(0); expect(await db.stockMovement.count()).toBe(0); }
  }, 15000);
  it.each(["wastage", "stocktake"])("preserves history when %s commits before removal", async operation => {
    const mutate = operation === "wastage" ? () => waste(wasteReq("delete-waste", 2)) : () => adjust(adjustReq("delete-adjust"), params);
    const [first, second] = await race(mutate, () => remove(new Request("http://localhost/api/inventory/item", { method: "DELETE" }), params));
    expect([first.status, second.status]).toEqual([operation === "wastage" ? 201 : 200, 200]);
    expect((await second.json()).mode).toBe("deactivated");
    expect(await db.stockMovement.count()).toBe(1);
    expect((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).isActive).toBe(false);
  }, 15000);
  it("rolls back actual pay-now when a recipe stock quantity is NaN", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"='NaN' WHERE id='item'`);
    const sale = () => payNow(new Request("http://localhost/api/restaurant/pay-now", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "nan-stock-sale" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], paymentMethodId: "cash" }) }));
    const response = await sale(); expect(response.status).not.toBe(201); expect(await db.payment.count()).toBe(0); expect(await db.folio.count()).toBe(0); expect(await db.stockMovement.count()).toBe(0);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=10 WHERE id='item'`);
    expect((await sale()).status).toBe(201); expect(await db.payment.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  });
  it.each(["pay-now", "room-charge"] as const)("refuses corrupt configured menu price for %s before any sale or stock write, then retries", async operation => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId",price) VALUES ('dish','hotel-a','NaN'),('foreign','hotel-b','NaN')`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash')`);
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel-a','Guest')`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',false)`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    const request = () => new Request(`http://localhost/api/restaurant/${operation === "pay-now" ? "pay-now" : "charge-to-room"}`, { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "bad-price-sale" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], ...(operation === "pay-now" ? { paymentMethodId: "cash" } : { folioId: "folio" }) }) });
    const execute = () => operation === "pay-now" ? payNow(request()) : chargeToRoom(request());
    expect((await execute()).status).not.toBe(201);
    expect(await db.payment.count()).toBe(0); expect(await db.order.count()).toBe(0); expect(await db.folioItem.count()).toBe(0); expect(await db.stockMovement.count()).toBe(0); expect(await db.folio.count()).toBe(1);
    await db.$executeRawUnsafe(`UPDATE "MenuItem" SET price=10 WHERE id='dish'`);
    const result = await execute(); expect(result.status).toBe(201); expect((await result.json()).total).toBe(10);
    expect(await db.folioItem.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
    expect((await (await execute()).json()).isIdempotentReplay).toBe(true);
  });
  it("withholds POS replay and status on inconsistent sale evidence and recovers without another charge or stock movement", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId",price) VALUES ('dish','hotel-a',10)`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash'),('other','hotel-a','Other'),('foreign','hotel-b','Foreign')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    const sale = () => payNow(new Request("http://localhost/api/restaurant/pay-now", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "pos-evidence" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], paymentMethodId: "cash", reference: "Ref1" }) }));
    const first = await sale(); expect(first.status).toBe(201); const data = await first.json();
    const status = () => paymentStatus(new Request(`http://localhost/api/restaurant/payments/status?key=pos-evidence&operation=PAY_NOW&fingerprint=${data.requestFingerprint}`));
    const cases = [
      [`UPDATE "Payment" SET amount='NaN' WHERE id=$1`,`UPDATE "Payment" SET amount=10 WHERE id=$1`, data.paymentId],
      [`UPDATE "Payment" SET amount=9 WHERE id=$1`,`UPDATE "Payment" SET amount=10 WHERE id=$1`, data.paymentId],
      [`UPDATE "Payment" SET "paymentMethodId"='foreign' WHERE id=$1`,`UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id=$1`, data.paymentId],
      [`UPDATE "FolioItem" SET "unitPrice"='NaN' WHERE "folioId"=$1`,`UPDATE "FolioItem" SET "unitPrice"=10 WHERE "folioId"=$1`, data.folioId],
      [`UPDATE "FolioItem" SET quantity=2 WHERE "folioId"=$1`,`UPDATE "FolioItem" SET quantity=1 WHERE "folioId"=$1`, data.folioId],
      [`UPDATE "Folio" SET "isClosed"=false WHERE id=$1`,`UPDATE "Folio" SET "isClosed"=true WHERE id=$1`, data.folioId],
    ];
    for (const [damage, repair, id] of cases) {
      await db.$executeRawUnsafe(damage, id);
      const replay = await sale(); expect(replay.status, damage).not.toBe(201); expect((await replay.json()).outcome).toBe('UNKNOWN');
      const check = await status(); expect(check.status, damage).toBe(503); expect(check.headers.get('cache-control')).toBe('no-store');
      expect(await db.payment.count()).toBe(1); expect(await db.folioItem.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
      await db.$executeRawUnsafe(repair, id); expect((await status()).status).toBe(200); expect((await (await sale()).json()).isIdempotentReplay).toBe(true);
    }
    for (const [damage, repair] of [
      [`UPDATE "Payment" SET reference='changed' WHERE id=$1`,`UPDATE "Payment" SET reference='Ref1' WHERE id=$1`],
      [`UPDATE "Payment" SET "paymentMethodId"='other' WHERE id=$1`,`UPDATE "Payment" SET "paymentMethodId"='cash' WHERE id=$1`],
    ]) {
      await db.$executeRawUnsafe(damage, data.paymentId); const replay = await sale(); expect(replay.status).toBe(409); expect((await replay.json()).outcome).toBe('UNKNOWN');
      // Status exposes persisted fields to the original actor; the client must
      // compare them with the saved attempt before clearing recovery.
      const check = await status(); expect(check.status).toBe(200); const current = await check.json();
      expect(current.paymentMethodId === 'cash' && current.reference === 'Ref1').toBe(false);
      await db.$executeRawUnsafe(repair, data.paymentId); expect((await sale()).status).toBe(201);
    }
  });
  it("rejects duplicated recipe ingredients before stock writes", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('one','hotel-a','recipe','item',1),('two','hotel-a','recipe','item',1)`);
    await expect(db.$transaction(tx => deduct(tx, [{ menuItemId: "dish", name: "Dish", quantity: 1, unitPrice: 1 }], "sale", "manager-a", "hotel-a"))).rejects.toThrow(/duplicate ingredient/);
    expect(await db.stockMovement.count()).toBe(0);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(10);
  });
  it("fails closed for empty and partially hidden foreign ingredient recipes", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    const sale = () => db.$transaction(tx => deduct(tx, [{ menuItemId: "dish", name: "Meal", quantity: 1, unitPrice: 1 }], "meal", "manager-a", "hotel-a"));
    await expect(sale()).rejects.toThrow(/no ingredients/);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('local','hotel-a','recipe','item',1),('foreign','hotel-b','recipe','foreign-item',1)`);
    await expect(sale()).rejects.toThrow(/invalid ingredient links/);
    await db.$executeRawUnsafe(`DELETE FROM "RecipeIngredient"`);
    await db.$executeRawUnsafe(`UPDATE "Recipe" SET "hotelId"='hotel-b' WHERE id='recipe'`);
    await expect(sale()).rejects.toThrow(/another hotel/);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('duplicate','hotel-a','dish',1)`);
    await expect(sale()).rejects.toThrow(/conflicting recipes/);
    expect(await db.stockMovement.count()).toBe(0);
  });
  it("rejects inactive recipe links without changing the recipe", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.inventoryItem.update({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } }, data: { isActive: false } });
    const request = new Request("http://localhost/api/recipes/recipe", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ portions: 3, ingredients: [{ inventoryItemId: "item", quantity: 1 }] }) });
    expect((await updateRecipe(request, { params: Promise.resolve({ id: "recipe" }) })).status).toBe(409);
    expect((await db.recipe.findUniqueOrThrow({ where: { id: "recipe" } })).portions).toBe(1);
    expect(await db.recipeIngredient.count()).toBe(0);
  });
  it.each(["recipe-first", "delete-first"])("coordinates recipe creation and removal: %s", async order => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    const create = () => createRecipe(new Request("http://localhost/api/recipes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ menuItemId: "dish", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 1 }] }) }));
    const del = () => remove(new Request("http://localhost/api/inventory/item", { method: "DELETE" }), params);
    const [first, second] = await race(order === "recipe-first" ? create : del, order === "recipe-first" ? del : create);
    expect([first.status, second.status]).toEqual(order === "recipe-first" ? [201, 200] : [200, 409]);
    const deletion = order === "recipe-first" ? second : first;
    expect((await deletion.json()).mode).toBe(order === "recipe-first" ? "deactivated" : "deleted");
    expect(await db.recipeIngredient.count()).toBe(order === "recipe-first" ? 1 : 0);
  }, 15000);
  it.each(["edit-first", "delete-first"])("coordinates recipe edits and removal: %s", async order => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    const edit = () => updateRecipe(new Request("http://localhost/api/recipes/recipe", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ingredients: [{ inventoryItemId: "item", quantity: 1 }] }) }), { params: Promise.resolve({ id: "recipe" }) });
    const del = () => remove(new Request("http://localhost/api/inventory/item", { method: "DELETE" }), params);
    const [first, second] = await race(order === "edit-first" ? edit : del, order === "edit-first" ? del : edit);
    expect([first.status, second.status]).toEqual(order === "edit-first" ? [200, 200] : [200, 409]);
    const deletion = order === "edit-first" ? second : first;
    expect((await deletion.json()).mode).toBe(order === "edit-first" ? "deactivated" : "deleted");
    expect(await db.recipeIngredient.count()).toBe(order === "edit-first" ? 1 : 0);
  }, 15000);
  it("binds new room-charge replay to the original actor while preserving legacy replay", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel-a','Guest')`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',false)`);
    const charge = () => chargeToRoom(new Request("http://localhost/api/restaurant/charge-to-room", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "actor-room-key" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], folioId: "folio" }) }));
    const first = await charge(); expect(first.status).toBe(201); const body = await first.json();
    const order = await db.order.findFirstOrThrow(); expect(order.requestFingerprint).toMatch(/^actor-v1:[0-9a-f]{64}$/); expect(order.requestFingerprint).not.toBe(body.requestFingerprint);
    state.userId = "manager-b"; const other = await charge(); expect(other.status).toBe(409); expect(await other.json()).toMatchObject({ outcome: "CONFLICT" });
    state.userId = "manager-a"; expect((await charge()).status).toBe(201);
    expect(await db.order.count()).toBe(1); expect(await db.folioItem.count()).toBe(1);
    await db.$executeRawUnsafe(`UPDATE "Order" SET "requestFingerprint"=$1 WHERE id=$2`, body.requestFingerprint, order.id);
    state.userId = "manager-b"; const legacy = await charge(); expect(legacy.status).toBe(201); expect(await legacy.json()).toMatchObject({ isIdempotentReplay: true });
    expect(await db.order.count()).toBe(1);
  });
  it("does not confirm a concurrently committed charge to another actor", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel-a','Guest')`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',false)`);
    const charge = () => chargeToRoom(new Request("http://localhost/api/restaurant/charge-to-room", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "actor-race-key" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], folioId: "folio" }) }));
    let acquired!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; });
    // Hold actor A in the actual menu lock; actor B reaches the hotel advisory
    // lock and may fail serialization or resolve the winner outside transaction.
    gate = { target: "menu", acquired, attempted: () => {}, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = charge(); await locked; state.userId = "manager-b"; const second = charge();
    // The second request waits on the hotel advisory lock, not the menu lock.
    release(); const [a, b] = await Promise.all([first, second]); gate = null;
    expect(a.status).toBe(201); expect(b.status).toBe(409); expect(await b.json()).toMatchObject({ outcome: "CONFLICT" });
    expect(await db.order.count()).toBe(1); expect(await db.folioItem.count()).toBe(1);
  }, 15000);
  it("rolls back actual room charges with duplicate ingredients and recovers after repair, even if the folio later closes", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel-a','Guest')`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',false)`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('one','hotel-a','recipe','item',1),('two','hotel-a','recipe','item',1)`);
    const charge = (key = "room-corrupt-key") => chargeToRoom(new Request("http://localhost/api/restaurant/charge-to-room", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], folioId: "folio" }) }));
    const failed = await charge(); expect(failed.status).toBe(400); expect(await failed.json()).toMatchObject({ outcome: "NOT_COMMITTED" });
    expect(await db.order.count()).toBe(0); expect(await db.orderItem.count()).toBe(0); expect(await db.folioItem.count()).toBe(0); expect(await db.stockMovement.count()).toBe(0);
    await db.$executeRawUnsafe(`DELETE FROM "RecipeIngredient" WHERE id='two'`);
    expect((await charge()).status).toBe(201);
    await db.$executeRawUnsafe(`UPDATE "Folio" SET "isClosed"=true WHERE id='folio'`);
    const replay = await charge(); expect(replay.status).toBe(201); expect(await replay.json()).toMatchObject({ isIdempotentReplay: true });
    const fresh = await charge("room-fresh-key"); expect(fresh.status).toBe(400); expect(await fresh.json()).toMatchObject({ outcome: "NOT_COMMITTED" });
    expect(await db.order.count()).toBe(1); expect(await db.orderItem.count()).toBe(1); expect(await db.folioItem.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  });
  it.each(["create", "edit", "delete"] as const)("charges a room before recipe %s under the actual handlers", async operation => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel-a','Guest')`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',false)`);
    if (operation !== "create") {
      await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
      await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    }
    const charge = () => chargeToRoom(new Request("http://localhost/api/restaurant/charge-to-room", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "room-charge-key" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], folioId: "folio" }) }));
    const writer = () => operation === "create"
      ? createRecipe(new Request("http://localhost/api/recipes", { method: "POST", body: JSON.stringify({ menuItemId: "dish", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }))
      : operation === "edit"
      ? updateRecipe(new Request("http://localhost/api/recipes/recipe", { method: "PATCH", body: JSON.stringify({ ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }), { params: Promise.resolve({ id: "recipe" }) })
      : deleteRecipe(new Request("http://localhost/api/recipes/recipe", { method: "DELETE" }), { params: Promise.resolve({ id: "recipe" }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }), waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { target: "menu", acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = charge(); await locked; const second = writer(); await waiting; release();
    const [a, b] = await Promise.all([first, second]); gate = null;
    expect(a.status).toBe(201); expect(b.status).toBe(operation === "create" ? 201 : 200);
    const retry = await charge(); expect(retry.status).toBe(201); expect(await retry.json()).toMatchObject({ isIdempotentReplay: true });
    expect(await db.order.count()).toBe(1); expect(await db.orderItem.count()).toBe(1); expect(await db.folioItem.count()).toBe(1);
    expect(await db.stockMovement.count()).toBe(operation === "create" ? 0 : 1);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(operation === "create" ? 10 : 9);
  }, 15000);
  it.each(["create", "edit", "delete"] as const)("rejects stale actual room charge after recipe %s, then retries", async operation => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Guest" (id,"hotelId","fullName") VALUES ('guest','hotel-a','Guest')`);
    await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',false)`);
    if (operation !== "create") {
      await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
      await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    }
    const charge = () => chargeToRoom(new Request("http://localhost/api/restaurant/charge-to-room", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "room-charge-key" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], folioId: "folio" }) }));
    const writer = () => operation === "create"
      ? createRecipe(new Request("http://localhost/api/recipes", { method: "POST", body: JSON.stringify({ menuItemId: "dish", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }))
      : operation === "edit"
      ? updateRecipe(new Request("http://localhost/api/recipes/recipe", { method: "PATCH", body: JSON.stringify({ ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }), { params: Promise.resolve({ id: "recipe" }) })
      : deleteRecipe(new Request("http://localhost/api/recipes/recipe", { method: "DELETE" }), { params: Promise.resolve({ id: "recipe" }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }), waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { target: "menu", acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = writer(); await locked; const second = charge(); await waiting; release();
    const [a, b] = await Promise.all([first, second]); gate = null;
    expect(a.status).toBe(operation === "create" ? 201 : 200); expect(b.status).toBe(409); expect(await b.json()).toMatchObject({ outcome: "UNKNOWN" });
    expect(await db.order.count()).toBe(0); expect(await db.folioItem.count()).toBe(0); expect(await db.stockMovement.count()).toBe(0);
    const retry = await charge(); expect(retry.status).toBe(201); expect((await charge()).status).toBe(201);
    expect(await db.order.count()).toBe(1); expect(await db.orderItem.count()).toBe(1); expect(await db.folioItem.count()).toBe(1);
    expect(await db.stockMovement.count()).toBe(operation === "delete" ? 0 : 1);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(operation === "delete" ? 10 : 8);
  }, 15000);
  it.each(["create", "delete"] as const)("handles actual pay-now before recipe %s with exact replay", async operation => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash')`);
    if (operation === "delete") {
      await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
      await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    }
    const sale = () => payNow(new Request("http://localhost/api/restaurant/pay-now", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "pay-create-delete" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], paymentMethodId: "cash" }) }));
    const writer = () => operation === "create"
      ? createRecipe(new Request("http://localhost/api/recipes", { method: "POST", body: JSON.stringify({ menuItemId: "dish", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }))
      : deleteRecipe(new Request("http://localhost/api/recipes/recipe", { method: "DELETE" }), { params: Promise.resolve({ id: "recipe" }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }), waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { target: "menu", acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = sale(); await locked; const second = writer(); await waiting; release();
    const [a, b] = await Promise.all([first, second]); gate = null;
    expect(a.status).toBe(201); expect(b.status).toBe(operation === "create" ? 201 : 200);
    const replay = await sale(); expect(replay.status).toBe(201); expect(await replay.json()).toMatchObject({ isIdempotentReplay: true });
    expect(await db.payment.count()).toBe(1); expect(await db.folio.count()).toBe(1); expect(await db.folioItem.count()).toBe(1);
    expect(await db.stockMovement.count()).toBe(operation === "create" ? 0 : 1);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(operation === "create" ? 10 : 9);
  }, 15000);
  it.each(["create", "delete"] as const)("rejects stale actual pay-now after recipe %s and retries once", async operation => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash')`);
    if (operation === "delete") {
      await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
      await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    }
    const sale = () => payNow(new Request("http://localhost/api/restaurant/pay-now", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "pay-create-delete" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], paymentMethodId: "cash" }) }));
    const writer = () => operation === "create"
      ? createRecipe(new Request("http://localhost/api/recipes", { method: "POST", body: JSON.stringify({ menuItemId: "dish", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }))
      : deleteRecipe(new Request("http://localhost/api/recipes/recipe", { method: "DELETE" }), { params: Promise.resolve({ id: "recipe" }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }), waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { target: "menu", acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = writer(); await locked; const second = sale(); await waiting; release();
    const [a, b] = await Promise.all([first, second]); gate = null;
    expect(a.status).toBe(operation === "create" ? 201 : 200); expect(b.status).toBe(409); expect(await b.json()).toMatchObject({ outcome: "UNKNOWN" });
    expect(await db.payment.count()).toBe(0); expect(await db.folio.count()).toBe(0); expect(await db.stockMovement.count()).toBe(0);
    expect((await sale()).status).toBe(201); expect((await sale()).status).toBe(201);
    expect(await db.payment.count()).toBe(1); expect(await db.folio.count()).toBe(1); expect(await db.folioItem.count()).toBe(1);
    expect(await db.stockMovement.count()).toBe(operation === "delete" ? 0 : 1);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(operation === "delete" ? 10 : 8);
  }, 15000);
  it("rolls back an actual payment, folio and guest for duplicate recipe links, then retries the same request after repair", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('one','hotel-a','recipe','item',1),('two','hotel-a','recipe','item',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash')`);
    const sale = () => payNow(new Request("http://localhost/api/restaurant/pay-now", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "broken-recipe-key" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], paymentMethodId: "cash" }) }));
    const failed = await sale(); expect(failed.status).toBe(500); expect(await failed.json()).toMatchObject({ outcome: "UNKNOWN" });
    expect(await db.payment.count()).toBe(0); expect(await db.folio.count()).toBe(0); expect(await db.guest.count()).toBe(0); expect(await db.stockMovement.count()).toBe(0);
    await db.$executeRawUnsafe(`DELETE FROM "RecipeIngredient" WHERE id='two'`);
    expect((await sale()).status).toBe(201); expect((await sale()).status).toBe(201);
    expect(await db.payment.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
  });
  it("atomically deducts shared multi-item ingredients and prevents a competing paid order from overselling", async () => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a'),('dish2','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1),('recipe2','hotel-a','dish2',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('one','hotel-a','recipe','item',3),('two','hotel-a','recipe2','item',3)`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash')`);
    const sale = (key: string, reversed: boolean) => payNow(new Request("http://localhost/api/restaurant/pay-now", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": key }, body: JSON.stringify({ items: (reversed ? ['dish2','dish'] : ['dish','dish2']).map(menuItemId => ({ menuItemId, quantity: 1 })), paymentMethodId: "cash" }) }));
    const responses = await Promise.all([sale("multi-sale-one", false), sale("multi-sale-two", true)]);
    expect(responses.filter(r => r.status === 201)).toHaveLength(1);
    const retryKey = responses[0].status === 201 ? "multi-sale-two" : "multi-sale-one";
    const retry = await sale(retryKey, retryKey === "multi-sale-two");
    expect(retry.status).not.toBe(201);
    expect(await db.payment.count()).toBe(1); expect(await db.folio.count()).toBe(1); expect(await db.folioItem.count()).toBe(2); expect(await db.stockMovement.count()).toBe(1);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(4);
  }, 15000);
  it.each(["sale-first", "edit-first"])("coordinates the actual paid order with recipe edits: %s", async order => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "PaymentMethod" (id,"hotelId",name) VALUES ('cash','hotel-a','Cash')`);
    const sale = () => payNow(new Request("http://localhost/api/restaurant/pay-now", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": "actual-pos-key" }, body: JSON.stringify({ items: [{ menuItemId: "dish", quantity: 1 }], paymentMethodId: "cash" }) }));
    const edit = () => updateRecipe(new Request("http://localhost/api/recipes/recipe", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }), { params: Promise.resolve({ id: "recipe" }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }), waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { target: "menu", acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const first = order === "sale-first" ? sale() : edit(); await locked;
    const second = order === "sale-first" ? edit() : sale(); await waiting; release();
    const [a, b] = await Promise.all([first, second]); gate = null;
    if (order === "sale-first") { expect(a.status).toBe(201); expect(b.status).toBe(200); }
    else { expect(a.status).toBe(200); expect(b.status).toBe(409); expect(await b.json()).toMatchObject({ code: "CONCURRENT_MUTATION_CONFLICT", outcome: "UNKNOWN" }); }
    const replay = await sale(); expect(replay.status).toBe(201);
    expect(await db.payment.count()).toBe(1); expect(await db.folio.count()).toBe(1); expect(await db.folioItem.count()).toBe(1); expect(await db.stockMovement.count()).toBe(1);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(order === "sale-first" ? 9 : 8);
    expect((await db.folio.findFirstOrThrow()).isClosed).toBe(true);
  }, 15000);
  it.each(["create", "edit", "delete"] as const)("serializes a sale before recipe %s", async operation => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    if (operation !== "create") {
      await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
      await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    }
    const writer = () => operation === "create"
      ? createRecipe(new Request("http://localhost/api/recipes", { method: "POST", body: JSON.stringify({ menuItemId: "dish", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }))
      : operation === "edit"
      ? updateRecipe(new Request("http://localhost/api/recipes/recipe", { method: "PATCH", body: JSON.stringify({ ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }), { params: Promise.resolve({ id: "recipe" }) })
      : deleteRecipe(new Request("http://localhost/api/recipes/recipe", { method: "DELETE" }), { params: Promise.resolve({ id: "recipe" }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }); const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { target: "menu", acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const sale = state.db.$transaction((tx: any) => deduct(tx, [{ menuItemId: "dish", name: "Meal", quantity: 1, unitPrice: 1 }], "meal", "manager-a", "hotel-a"), { isolationLevel: "Serializable" });
    await locked; const mutation = writer(); await waiting; release();
    const outcomes = await Promise.allSettled([sale, mutation]); gate = null;
    expect(outcomes[0].status).toBe("fulfilled"); expect(outcomes[1].status).toBe("fulfilled");
    if (outcomes[1].status === "fulfilled") expect((outcomes[1].value as Response).status).toBe(operation === "create" ? 201 : 200);
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(operation === "create" ? 10 : 9);
    expect(await db.stockMovement.count()).toBe(operation === "create" ? 0 : 1);
  }, 15000);
  it.each(["create", "edit", "delete"] as const)("rejects a stale serializable sale after recipe %s then uses fresh state on retry", async operation => {
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" (id,"hotelId") VALUES ('dish','hotel-a')`);
    if (operation !== "create") {
      await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('recipe','hotel-a','dish',1)`);
      await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('ingredient','hotel-a','recipe','item',1)`);
    }
    const writer = () => operation === "create"
      ? createRecipe(new Request("http://localhost/api/recipes", { method: "POST", body: JSON.stringify({ menuItemId: "dish", portions: 1, ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }))
      : operation === "edit"
      ? updateRecipe(new Request("http://localhost/api/recipes/recipe", { method: "PATCH", body: JSON.stringify({ ingredients: [{ inventoryItemId: "item", quantity: 2 }] }) }), { params: Promise.resolve({ id: "recipe" }) })
      : deleteRecipe(new Request("http://localhost/api/recipes/recipe", { method: "DELETE" }), { params: Promise.resolve({ id: "recipe" }) });
    let acquired!: () => void, attempted!: () => void, release!: () => void;
    const locked = new Promise<void>(resolve => { acquired = resolve; }); const waiting = new Promise<void>(resolve => { attempted = resolve; });
    gate = { target: "menu", acquired, attempted, release: new Promise<void>(resolve => { release = resolve; }), calls: 0 };
    const mutation = writer(); await locked;
    const sale = state.db.$transaction(async (tx: any) => {
      await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = 'item' AND "hotelId" = 'hotel-a'`; // establish a real-table serializable snapshot before the writer commits
      await deduct(tx, [{ menuItemId: "dish", name: "Meal", quantity: 1, unitPrice: 1 }], "meal", "manager-a", "hotel-a");
    }, { isolationLevel: "Serializable" });
    await waiting; release();
    const outcomes = await Promise.allSettled([mutation, sale]); gate = null;
    expect(outcomes[0].status).toBe("fulfilled");
    if (outcomes[0].status === "fulfilled") expect((outcomes[0].value as Response).status).toBe(operation === "create" ? 201 : 200);
    expect(outcomes[1].status).toBe("rejected");
    if (outcomes[1].status === "rejected") {
      expect(outcomes[1].reason).toMatchObject({ code: "P2010", meta: expect.objectContaining({ code: "40001" }) });
    }
    expect(await db.stockMovement.count()).toBe(0);
    await db.$transaction(tx => deduct(tx, [{ menuItemId: "dish", name: "Meal", quantity: 1, unitPrice: 1 }], "meal", "manager-a", "hotel-a"), { isolationLevel: "Serializable" });
    expect(Number((await db.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item", hotelId: "hotel-a" } } })).currentStock)).toBe(operation === "delete" ? 10 : 8);
  }, 15000);
  it("refuses foreign stock and unauthorized staff", async () => {
    state.hotelId = "hotel-b"; expect((await purchase(purchaseReq("foreign-key"))).status).toBe(404); expect((await waste(wasteReq("foreign-key"))).status).toBe(404);
    state.hotelId = "hotel-a"; state.role = "WAITER"; expect((await purchase(purchaseReq("staff-key"))).status).toBe(403); expect((await waste(wasteReq("staff-key"))).status).toBe(403);
    expect(await db.purchase.count()).toBe(0); expect(await db.wastage.count()).toBe(0);
  });
});
