import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { inventoryRequest, mutationFingerprint } from "@/lib/inventory-idempotency";
import { InvalidInventoryReplayEvidenceError } from "@/lib/inventory-replay-evidence";
import { recordAudit } from "@/lib/audit";

type Fields = { name: string; category: string; supplier: string | null; reorderLevel: string; costPerUnit: string };
function parseFields(value: unknown, normalize: boolean): Fields | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).sort().join(",") !== "category,costPerUnit,name,reorderLevel,supplier" ||
      typeof obj.name !== "string" || !obj.name.trim() || obj.name.length > 200 || typeof obj.category !== "string" || !obj.category.trim() || obj.category.length > 200 ||
      (obj.supplier !== null && (typeof obj.supplier !== "string" || obj.supplier.length > 200))) return null;
  function number(raw: unknown, places: number, limit: string) {
    if ((typeof raw !== "string" && typeof raw !== "number") || (typeof raw === "string" && !raw.trim())) return null;
    try { const d = new Prisma.Decimal(raw); return d.isFinite() && d.gte(0) && d.lt(limit) && d.decimalPlaces() <= places ? d.toString() : null; } catch { return null; }
  }
  const reorderLevel = number(obj.reorderLevel,2,"10000000000"), costPerUnit = number(obj.costPerUnit,4,"1000000");
  if (reorderLevel === null || costPerUnit === null) return null;
  const supplier = normalize && typeof obj.supplier === "string" ? obj.supplier.trim() || null : obj.supplier as string | null;
  return {name: normalize ? obj.name.trim() : obj.name, category: normalize ? obj.category.trim() : obj.category, supplier, reorderLevel, costPerUnit};
}
function equal(a: Fields, b: Fields) { return a.name===b.name && a.category===b.category && a.supplier===b.supplier && a.reorderLevel===b.reorderLevel && a.costPerUnit===b.costPerUnit; }

/** First-party metadata edit, bound to the displayed values and a durable key. */
export async function updateInventoryMetadata(req: Request, id: string, hotelId: string, actorId: string, input: Record<string, unknown>) {
  if (req.headers.get("x-expected-hotel-id") !== hotelId || req.headers.get("x-expected-actor-id") !== actorId) return NextResponse.json({error:"Hotel or user changed. Refresh inventory."},{status:409});
  if (Object.keys(input).sort().join(",") !== "data,expected") return NextResponse.json({error:"Invalid inventory edit."},{status:400});
  const expected = parseFields(input.expected,false), data = parseFields(input.data,true);
  if (!expected || !data) return NextResponse.json({error:"Invalid inventory metadata."},{status:400});
  const payload = {id, expected, data};
  const key = (req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key") || "").trim();
  const fingerprint = mutationFingerprint(actorId,payload);
  return inventoryRequest(req,hotelId,actorId,"INVENTORY_METADATA",payload,async tx => {
    const rows = await tx.$queryRaw<Array<{name:string;category:string;supplier:string|null;reorderLevel:string;costPerUnit:string;isActive:boolean}>>`
      SELECT name,category,supplier,"reorderLevel"::text AS "reorderLevel","costPerUnit"::text AS "costPerUnit","isActive"
      FROM "InventoryItem" WHERE id = ${id} AND "hotelId" = ${hotelId} FOR UPDATE
    `;
    if (rows.length===0) return {status:404,body:{error:"Item not found."}};
    const current = parseFields({name:rows[0].name,category:rows[0].category,supplier:rows[0].supplier,reorderLevel:rows[0].reorderLevel,costPerUnit:rows[0].costPerUnit},false);
    if (!rows[0].isActive || !current || !equal(current,expected)) return {status:409,body:{error:"Inventory details changed or contain invalid data. Refresh before editing."}};
    await tx.inventoryItem.update({where:{id_hotelId:{id,hotelId}},data:{...data,reorderLevel:new Prisma.Decimal(data.reorderLevel),costPerUnit:new Prisma.Decimal(data.costPerUnit)}});
    const auditId=randomUUID();
    await recordAudit({id:auditId,hotelId,userId:actorId,action:"INVENTORY_METADATA_UPDATED",entity:"INVENTORY_ITEM",entityId:id,metadata:{key,fingerprint,expected,data}},tx,{strict:true});
    return {status:200,body:{id,...data,auditId}};
  },{fingerprintVersion:"inventory-metadata-v1",expectedStatus:200,isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted,validateReplay:async(tx,saved)=>{
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new InvalidInventoryReplayEvidenceError();
    const response=saved as Record<string,unknown>;
    const fields=parseFields({name:response.name,category:response.category,supplier:response.supplier,reorderLevel:response.reorderLevel,costPerUnit:response.costPerUnit},false);
    if (response.id!==id || typeof response.auditId!=="string" || !response.auditId || !fields || !equal(fields,data)) throw new InvalidInventoryReplayEvidenceError();
    const audits=await tx.$queryRaw<Array<{id:string;hotelId:string|null;userId:string|null;action:string;entity:string;entityId:string|null;metadata:unknown}>>`
      SELECT id,"hotelId","userId",action,entity,"entityId",metadata FROM "AuditLog" WHERE id=${response.auditId} AND "hotelId"=${hotelId} FOR SHARE
    `;
    const audit=audits[0];
    if (audits.length!==1 || audit.userId!==actorId || audit.action!=="INVENTORY_METADATA_UPDATED" || audit.entity!=="INVENTORY_ITEM" || audit.entityId!==id ||
        !audit.metadata || typeof audit.metadata!=="object" || Array.isArray(audit.metadata)) throw new InvalidInventoryReplayEvidenceError();
    const metadata=audit.metadata as Record<string,unknown>;
    const auditExpected=parseFields(metadata.expected,false), auditData=parseFields(metadata.data,false);
    if (metadata.key!==key || metadata.fingerprint!==fingerprint || !auditExpected || !auditData || !equal(auditExpected,expected) || !equal(auditData,data)) throw new InvalidInventoryReplayEvidenceError();
  }});
}
