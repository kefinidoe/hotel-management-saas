import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", role: "MANAGER", pauseGuard: false }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: async () => ({ hotelId: state.hotelId, userId: "user-a", role: state.role, hotel: { timezone: "UTC" } }) }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", async () => { const { NextResponse } = await import("next/server"); return { getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: "user-a", role: state.role }), requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], RESTAURANT_POS: ["MANAGER"] } }; });
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `inventory_history_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let purchases: typeof import("@/app/api/purchases/route").GET;
let wastage: typeof import("@/app/api/wastage/route").GET;
let movements: typeof import("@/app/api/stock-movements/route").GET;
let itemDetail: typeof import("@/app/api/inventory/[id]/route").GET;
let menu: typeof import("@/app/api/menu/route").GET;
let inventoryList: typeof import("@/app/api/inventory/route").GET;
let inventoryPage: typeof import("@/app/dashboard/inventory/page").default;
let loadMenuSnapshot: typeof import("@/lib/menu-snapshot").loadMenuSnapshot;
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const result = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(result[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE','SUSPENDED')`,
    `CREATE TYPE "WastageReason" AS ENUM ('SPOILAGE','EXPIRED','BURNT','DAMAGED','PREP_WASTE','OTHER')`,
    `CREATE TYPE "StockMovementType" AS ENUM ('PURCHASE','MEAL_SALE','WASTAGE','ADJUSTMENT','OPENING_BALANCE')`,
    `CREATE TABLE "User" (id text PRIMARY KEY,name text NOT NULL,"isActive" boolean NOT NULL)`,
    `CREATE TABLE "HotelMembership" (id text PRIMARY KEY,"hotelId" text NOT NULL,"userId" text NOT NULL,status "MembershipStatus" NOT NULL)`,
    `CREATE TABLE "InventoryItem" (id text PRIMARY KEY,"hotelId" text NOT NULL,sku text NOT NULL,name text NOT NULL,category text NOT NULL,unit text NOT NULL,"currentStock" numeric NOT NULL,"stockVersion" int NOT NULL,"reorderLevel" numeric NOT NULL,"costPerUnit" numeric NOT NULL,supplier text,"isActive" boolean NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "StockMovement" (id text PRIMARY KEY,"hotelId" text NOT NULL,"inventoryItemId" text NOT NULL,type "StockMovementType" NOT NULL,quantity numeric NOT NULL,"beforeQty" numeric NOT NULL,"afterQty" numeric NOT NULL,reference text,"userId" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "MenuCategory" (id text PRIMARY KEY,"hotelId" text NOT NULL,name text NOT NULL,UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "MenuItem" (id text PRIMARY KEY,"hotelId" text NOT NULL,"categoryId" text NOT NULL,name text NOT NULL,price numeric NOT NULL,"isActive" boolean NOT NULL,UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "Recipe" (id text PRIMARY KEY,"hotelId" text NOT NULL,"menuItemId" text NOT NULL,portions int NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "RecipeIngredient" (id text PRIMARY KEY,"hotelId" text NOT NULL,"recipeId" text NOT NULL,"inventoryItemId" text NOT NULL,quantity numeric NOT NULL)`,
    `CREATE TABLE "Purchase" (id text PRIMARY KEY,"hotelId" text NOT NULL,"inventoryItemId" text NOT NULL,supplier text NOT NULL,"invoiceNumber" text,quantity numeric NOT NULL,"unitCost" numeric NOT NULL,"totalCost" numeric NOT NULL,"purchaseDate" timestamp NOT NULL,"createdById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "Wastage" (id text PRIMARY KEY,"hotelId" text NOT NULL,"inventoryItemId" text NOT NULL,quantity numeric NOT NULL,reason "WastageReason" NOT NULL,department text,"recordedById" text NOT NULL,"accountableUserId" text,"accountableName" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `INSERT INTO "User" VALUES ('user-a','Local Manager',true),('user-b','Foreign Person',true)`,
    `INSERT INTO "HotelMembership" VALUES ('ma','hotel-a','user-a','ACTIVE'),('mb','hotel-b','user-b','ACTIVE')`,
    `INSERT INTO "InventoryItem" (id,"hotelId",sku,name,category,unit,"currentStock","stockVersion","reorderLevel","costPerUnit","isActive") VALUES ('item-a','hotel-a','A','Rice','Food','g',10,0,1,1.2345,true),('item-b','hotel-b','B','Foreign Item','Food','g',10,0,1,3,true)`,
    `INSERT INTO "Purchase" (id,"hotelId","inventoryItemId",supplier,quantity,"unitCost","totalCost","purchaseDate","createdById") VALUES ('p-a','hotel-a','item-a','Farm',1,1.2345,1.23,now(),'user-a'),('p-former','hotel-a','item-a','Farm',1,1.2345,1.23,now(),'user-b'),('p-b','hotel-b','item-b','Farm',1,3,3,now(),'user-b'),('p-broken','hotel-a','item-b','Farm',1,3,3,now(),'user-b')`,
    `INSERT INTO "Wastage" (id,"hotelId","inventoryItemId",quantity,reason,"recordedById","accountableName") VALUES ('w-a','hotel-a','item-a',2.5,'SPOILAGE','user-a','Chef'),('w-b','hotel-b','item-b',1,'SPOILAGE','user-b','Chef'),('w-broken','hotel-a','item-b',1,'SPOILAGE','user-b','Chef')`,
    `INSERT INTO "StockMovement" (id,"hotelId","inventoryItemId",type,quantity,"beforeQty","afterQty","userId") VALUES ('m-a','hotel-a','item-a','PURCHASE',1,0,1,'user-a'),('m-former','hotel-a','item-a','PURCHASE',1,1,2,'user-b'),('m-broken','hotel-a','item-b','PURCHASE',1,1,2,'user-b'),('m-b','hotel-b','item-b','PURCHASE',1,1,2,'user-b')`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = new Proxy(db, { get(target, prop) {
    if (prop === "$transaction") return (fn: (tx: any) => unknown, options: any) => target.$transaction((tx) => fn(new Proxy(tx, { get(inner, key) {
      if (key === "$queryRaw") return async (parts: TemplateStringsArray, ...values: unknown[]) => {
        const result = await (inner.$queryRaw as any)(parts, ...values);
        if (state.pauseGuard && parts.join("").includes('"InventoryItem"') && parts.join("").includes("AS invalid")) {
          state.pauseGuard = false;
          await new Promise(resolve => setTimeout(resolve, 5500));
        }
        return result;
      };
      const value = Reflect.get(inner, key); return typeof value === "function" ? value.bind(inner) : value;
    } })) as any, options);
    const value = Reflect.get(target, prop); return typeof value === "function" ? value.bind(target) : value;
  } }); purchases = (await import("@/app/api/purchases/route")).GET; wastage = (await import("@/app/api/wastage/route")).GET;
  movements = (await import("@/app/api/stock-movements/route")).GET; itemDetail = (await import("@/app/api/inventory/[id]/route")).GET;
  menu = (await import("@/app/api/menu/route")).GET;
  inventoryList = (await import("@/app/api/inventory/route")).GET;
  inventoryPage = (await import("@/app/dashboard/inventory/page")).default;
  loadMenuSnapshot = (await import("@/lib/menu-snapshot")).loadMenuSnapshot;
}, 30000);
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("native Prisma inventory history on handwritten local fixture", () => {
  it("scopes both parent and item and withholds foreign global names", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    const response = await purchases(); const body = await response.json();
    expect(response.status).toBe(200); expect(body.map((row: any) => row.id).sort()).toEqual(["p-a", "p-former"]);
    expect(body.find((row: any) => row.id === "p-former").createdByName).toBe("Former staff");
    expect(body.find((row: any) => row.id === "p-a").createdByName).toBe("Local Manager");
    expect(JSON.stringify(body)).not.toContain("Foreign Person");
    state.hotelId = "hotel-b";
    expect((await (await purchases()).json()).map((row: any) => row.id)).toEqual(["p-b"]);
  });
  it("scopes wastage, and exposes its current-cost estimate as such", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    const body = await (await wastage()).json(); expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ id: "w-a", value: 3.09, valuationBasis: "CURRENT_ITEM_COST", recordedByName: "Local Manager" });
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "costPerUnit"=2 WHERE id='item-a'`);
    expect((await (await wastage()).json())[0].value).toBe(5);
  });
  it("protects recorder identity and item tenancy in movement list and item detail", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    const response = await movements(new Request("http://localhost/api/stock-movements")); const list = await response.json();
    expect(list.map((row: any) => row.id).sort()).toEqual(["m-a", "m-former"]);
    expect(list.find((row: any) => row.id === "m-former").userName).toBe("Former staff");
    const detail = await itemDetail(new Request("http://localhost/api/inventory/item-a"), { params: Promise.resolve({ id: "item-a" }) });
    expect(detail.status).toBe(200); const body = await detail.json();
    expect(body.stockMovements.find((row: any) => row.id === "m-former").userName).toBe("Former staff");
    expect(JSON.stringify(body)).not.toContain("Foreign Person");
    expect((await movements(new Request("http://localhost/api/stock-movements?itemId=item-b"))).status).toBe(404);
  });
  it("fails closed on corrupt inventory numbers for list and page, without exposing another hotel", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    const request = (headers: Record<string, string> = {}) => new Request("http://localhost/api/inventory", { headers });
    expect((await inventoryList(request({ "x-expected-hotel-id": "hotel-b" }))).status).toBe(409);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"='NaN' WHERE id='item-b'`);
    expect((await inventoryList(request())).status).toBe(200);
    for (const column of ["currentStock", "reorderLevel", "costPerUnit"]) {
      await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "${column}"='NaN' WHERE id='item-a'`);
      const response = await inventoryList(request()); expect(response.status).toBe(503); expect(response.headers.get("cache-control")).toBe("no-store");
      const page = await inventoryPage(); expect(page.props.role).toBe("alert");
      await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "${column}"=1 WHERE id='item-a'`);
    }
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=10 WHERE id IN ('item-a','item-b')`);
    const good = await inventoryList(request()); expect(good.status).toBe(200); expect(good.headers.get("cache-control")).toBe("no-store");
    expect((await inventoryPage()).props.hotelId).toBe("hotel-a");
  });
  it("loads the inventory page after a slow snapshot guard", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER"; state.pauseGuard = true;
    expect((await inventoryPage()).props.hotelId).toBe("hotel-a");
    expect(state.pauseGuard).toBe(false);
  }, 15000);
  it("holds the inventory integrity check and values in one repeatable-read snapshot", async () => {
    const { assertInventoryItemsFinite } = await import("@/lib/inventory-read-integrity");
    let checked!: () => void, resume!: () => void;
    const ready = new Promise<void>(resolve => { checked = resolve; });
    const release = new Promise<void>(resolve => { resume = resolve; });
    const read = db.$transaction(async tx => {
      await assertInventoryItemsFinite(tx, "hotel-a", false); checked(); await release;
      return tx.inventoryItem.findUniqueOrThrow({ where: { id_hotelId: { id: "item-a", hotelId: "hotel-a" } } });
    }, { isolationLevel: "RepeatableRead" });
    await ready;
    try { await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"='NaN' WHERE id='item-a'`); }
    finally { resume(); }
    expect(Number((await read).currentStock)).toBe(10);
    expect((await inventoryList(new Request("http://localhost/api/inventory"))).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=10 WHERE id='item-a'`);
  });
  it("does not publish daily totals when a selected movement or purchase contains NaN", async () => {
    state.hotelId = "hotel-a";
    await db.$executeRawUnsafe(`INSERT INTO "StockMovement" (id,"hotelId","inventoryItemId",type,quantity,"beforeQty","afterQty") VALUES ('nan-move','hotel-a','item-a','WASTAGE','NaN',1,0)`);
    expect((await inventoryPage()).props.role).toBe("alert");
    await db.$executeRawUnsafe(`DELETE FROM "StockMovement" WHERE id='nan-move'`);
    await db.$executeRawUnsafe(`UPDATE "Purchase" SET "totalCost"='NaN' WHERE id='p-a'`);
    expect((await inventoryPage()).props.role).toBe("alert");
    await db.$executeRawUnsafe(`UPDATE "Purchase" SET "totalCost"=1.23 WHERE id='p-a'`);
    expect((await inventoryPage()).props.hotelId).toBe("hotel-a");
  });
  it("withholds corrupt displayed purchase, wastage and movement numbers, and recovers after correction", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    const movementRead = () => movements(new Request("http://localhost/api/stock-movements"));
    const detailRead = () => itemDetail(new Request("http://localhost/api/inventory/item-a"), { params: Promise.resolve({ id: "item-a" }) });
    for (const column of ["quantity", "unitCost", "totalCost"]) {
      await db.$executeRawUnsafe(`UPDATE "Purchase" SET "${column}"='NaN' WHERE id='p-a'`);
      expect((await purchases()).status).toBe(503);
      await db.$executeRawUnsafe(`UPDATE "Purchase" SET "${column}"=1 WHERE id='p-a'`);
    }
    await db.$executeRawUnsafe(`UPDATE "Purchase" SET quantity='NaN' WHERE id='p-b'`);
    const goodPurchase = await purchases(); expect(goodPurchase.status).toBe(200); expect(goodPurchase.headers.get("cache-control")).toBe("no-store");
    await db.$executeRawUnsafe(`UPDATE "Purchase" SET quantity=1 WHERE id='p-b'`);
    await db.$executeRawUnsafe(`UPDATE "Wastage" SET quantity='NaN' WHERE id='w-a'`);
    expect((await wastage()).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "Wastage" SET quantity=2.5 WHERE id='w-a'`);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "costPerUnit"='NaN' WHERE id='item-a'`);
    expect((await wastage()).status).toBe(503); expect((await detailRead()).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "costPerUnit"=2 WHERE id='item-a'`);
    for (const column of ["quantity", "beforeQty", "afterQty"]) {
      await db.$executeRawUnsafe(`UPDATE "StockMovement" SET "${column}"='NaN' WHERE id='m-a'`);
      expect((await movementRead()).status).toBe(503); expect((await detailRead()).status).toBe(503);
      await db.$executeRawUnsafe(`UPDATE "StockMovement" SET "${column}"=1 WHERE id='m-a'`);
    }
    expect((await wastage()).status).toBe(200); expect((await movementRead()).status).toBe(200); expect((await detailRead()).status).toBe(200);
  });
  it("fails closed on hidden foreign recipe and partially hidden ingredient links in menu", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    await db.$executeRawUnsafe(`INSERT INTO "MenuCategory" VALUES ('category-a','hotel-a','Food')`);
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" VALUES ('normal','hotel-a','category-a','Normal',5,true),('tracked','hotel-a','category-a','Tracked',5,true),('hidden','hotel-a','category-a','Hidden',5,true),('partial','hotel-a','category-a','Partial',5,true),('foreign','hotel-b','category-a','Foreign secret',5,true)`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('tracked-recipe','hotel-a','tracked',1),('foreign-recipe','hotel-b','hidden',1),('partial-recipe','hotel-a','partial',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('tracked-child','hotel-a','tracked-recipe','item-a',2),('local-child','hotel-a','partial-recipe','item-a',1),('foreign-child','hotel-b','partial-recipe','item-b',1)`);
    const response = await menu(); expect(response.status).toBe(200);
    const body = await response.json();
    expect(await loadMenuSnapshot("hotel-a")).toEqual(body);
    const items = body[0].items;
    expect(items.find((item: any) => item.id === "normal")).toMatchObject({ availablePortions: 0, stockLinkMissing: true });
    expect(items.find((item: any) => item.id === "tracked").availablePortions).toBe(5);
    expect(items.find((item: any) => item.id === "hidden").availablePortions).toBe(0);
    expect(items.find((item: any) => item.id === "partial").availablePortions).toBe(0);
    expect(JSON.stringify(body)).not.toContain("Foreign secret");
    await db.$executeRawUnsafe(`UPDATE "RecipeIngredient" SET quantity='NaN' WHERE id='tracked-child'`);
    expect((await itemDetail(new Request("http://localhost/api/inventory/item-a"), { params: Promise.resolve({ id: "item-a" }) })).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "RecipeIngredient" SET quantity=2 WHERE id='tracked-child'`);
    expect((await itemDetail(new Request("http://localhost/api/inventory/item-a"), { params: Promise.resolve({ id: "item-a" }) })).status).toBe(200);
  });
  it("withholds a menu with corrupt visible prices until repaired, without affecting other hotels", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    await db.$executeRawUnsafe(`UPDATE "MenuItem" SET price='NaN' WHERE id='foreign'`);
    expect((await menu()).status).toBe(200);
    await db.$executeRawUnsafe(`UPDATE "MenuItem" SET price='NaN' WHERE id='normal'`);
    const response = await menu(); expect(response.status).toBe(503); expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(loadMenuSnapshot('hotel-a')).rejects.toThrow(/menu prices/i);
    await db.$executeRawUnsafe(`UPDATE "MenuItem" SET price=-1 WHERE id='normal'`);
    expect((await menu()).status).toBe(503);
    await db.$executeRawUnsafe(`UPDATE "MenuItem" SET price=5 WHERE id='normal'`);
    const repaired = await menu(); expect(repaired.status).toBe(200); expect((await repaired.json())[0].items.find((item: any) => item.id === 'normal').price).toBe(5);
  });
  it("does not advertise a dish with one finite and one NaN stock ingredient", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" (id,"hotelId",sku,name,category,unit,"currentStock","stockVersion","reorderLevel","costPerUnit","isActive") VALUES ('nan-item','hotel-a','N','Bad','Food','g','NaN',0,1,1,true)`);
    await db.$executeRawUnsafe(`INSERT INTO "MenuItem" VALUES ('nan-dish','hotel-a','category-a','NaN Dish',5,true)`);
    await db.$executeRawUnsafe(`INSERT INTO "Recipe" (id,"hotelId","menuItemId",portions) VALUES ('nan-recipe','hotel-a','nan-dish',1)`);
    await db.$executeRawUnsafe(`INSERT INTO "RecipeIngredient" VALUES ('nan-a','hotel-a','nan-recipe','item-a',1),('nan-b','hotel-a','nan-recipe','nan-item',1)`);
    const body = await (await menu()).json();
    expect(body[0].items.find((item: any) => item.id === "nan-dish").availablePortions).toBe(0);
  });
  it("rejects non-management access", async () => {
    state.role = "WAITER"; expect((await purchases()).status).toBe(403); expect((await wastage()).status).toBe(403); state.role = "MANAGER";
  });
  it("fails rather than returning an empty history on database failure and succeeds on retry", async () => {
    state.hotelId = "hotel-a"; state.role = "MANAGER";
    await db.$executeRawUnsafe('ALTER TABLE "Purchase" RENAME TO "Purchase_hidden"');
    try { await expect(purchases()).rejects.toThrow(); }
    finally { await db.$executeRawUnsafe('ALTER TABLE "Purchase_hidden" RENAME TO "Purchase"'); }
    expect((await (await purchases()).json()).length).toBe(2);
  });
});
