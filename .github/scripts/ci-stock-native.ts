/** CI only: native stock race on the marked, newly migrated disposable cluster. */
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { deductRecipeStock } from "../../lib/recipe-stock";

const root = process.env.CI_DISPOSABLE_ROOT, runner = process.env.RUNNER_TEMP;
if (process.env.CI !== "true" || !root || !runner || !realpathSync(root).startsWith(realpathSync(runner) + path.sep) || readFileSync(path.join(root, "DISPOSABLE"), "utf8").trim() !== "DISPOSABLE_HOTEL_SAAS_ONLY") throw new Error("Disposable CI marker required");
const db = new PrismaClient({datasources: {db: {url: "postgresql://postgres@127.0.0.1:55434/hotel_saas_disposable_audit"}}});
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
async function main() {
  const identity = await db.$queryRaw<Array<{dir:string; name:string}>>`SELECT current_setting('data_directory') AS dir, current_database() AS name`;
  assert(identity.length === 1 && realpathSync(identity[0].dir) === realpathSync(path.join(root!, "pgdata")) && identity[0].name === "hotel_saas_disposable_audit", "Unexpected database");
  const tag=randomUUID();
  const hotel=await db.hotel.create({data:{name:"Fictional stock test",slug:`stock-${tag}`}});
  const user=await db.user.create({data:{name:"Fictional manager",email:`${tag}@example.invalid`,passwordHash:"fictional-only"}});
  const cat=await db.menuCategory.create({data:{hotelId:hotel.id,name:"Drinks"}});
  const menu=await db.menuItem.create({data:{hotelId:hotel.id,categoryId:cat.id,name:"Soda",price:100}});
  const stock=await db.inventoryItem.create({data:{hotelId:hotel.id,sku:`stock-${tag}`,name:"Soda",category:"Drinks",unit:"pcs",currentStock:1}});
  await db.recipe.create({data:{hotelId:hotel.id,menuItemId:menu.id,portions:1,ingredients:{create:[{hotelId:hotel.id,inventoryItemId:stock.id,quantity:1}]}}});
  const sale=()=>db.$transaction(tx=>deductRecipeStock(tx,[{menuItemId:menu.id,name:menu.name,unitPrice:100,quantity:1}],"fictional sale",user.id,hotel.id),{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  const results=await Promise.allSettled([sale(),sale()]);
  assert(results.filter(r=>r.status==="fulfilled").length===1,"Expected exactly one competing stock deduction");
  assert((await db.inventoryItem.findUniqueOrThrow({where:{id:stock.id}})).currentStock.toString()==="0","Stock did not end at zero");
  assert(await db.stockMovement.count({where:{hotelId:hotel.id,inventoryItemId:stock.id,type:"MEAL_SALE"}})===1,"Unexpected movement count");
  await db.inventoryItem.update({where:{id:stock.id},data:{currentStock:1}});
  try { await db.$transaction(async tx=>{await deductRecipeStock(tx,[{menuItemId:menu.id,name:menu.name,unitPrice:100,quantity:1}],"rollback",user.id,hotel.id);throw new Error("intentional rollback");}); throw new Error("Rollback did not throw"); } catch(e) { assert(e instanceof Error && e.message==="intentional rollback","Unexpected rollback error"); }
  assert((await db.inventoryItem.findUniqueOrThrow({where:{id:stock.id}})).currentStock.toString()==="1","Rollback changed stock");
  assert(await db.stockMovement.count({where:{hotelId:hotel.id,inventoryItemId:stock.id,type:"MEAL_SALE"}})===1,"Rollback retained movement");
  console.log("PASS: native standalone stock competition and transactional rollback on marked disposable PostgreSQL");
}
main().finally(()=>db.$disconnect()).catch(error=>{console.error(error);process.exitCode=1;});
