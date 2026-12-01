import { describe, expect, it } from 'vitest';
import { validInventoryRecoveryResponse as valid } from '@/lib/inventory-recovery-response';
const time='2026-11-03T00:00:00.000Z';
const hotel='hotel', actor='actor';
const common={id:'id',hotelId:hotel,createdAt:time};
const cases = [
  {op:'OPENING_BALANCE' as const,path:'/api/inventory',status:201,request:{sku:'sku',name:'Rice',category:'Food',unit:'g',supplier:null,currentStock:2,reorderLevel:1,costPerUnit:0.1234},response:{...common,sku:'sku',name:'Rice',category:'Food',unit:'g',supplier:null,currentStock:'2.00',reorderLevel:'1.00',costPerUnit:'0.1234'}},
  {op:'PURCHASE' as const,path:'/api/purchases',status:201,request:{inventoryItemId:'i',supplier:' Vendor ',quantity:3,unitCost:0.125},response:{...common,inventoryItemId:'i',createdById:actor,supplier:'Vendor',invoiceNumber:null,quantity:'3',unitCost:'0.125',totalCost:'0.38',purchaseDate:time}},
  {op:'WASTAGE' as const,path:'/api/wastage',status:201,request:{inventoryItemId:'i',quantity:1,reason:'SPOILAGE',accountableName:' Cook '},response:{...common,inventoryItemId:'i',recordedById:actor,quantity:'1',reason:'SPOILAGE',accountableName:'Cook',accountableUserId:null,department:null}},
  {op:'ADJUSTMENT' as const,path:'/api/inventory/i',status:200,request:{newQuantity:3,expectedQuantity:5,expectedVersion:1,reason:'count'},response:{ok:true,movement:{...common,inventoryItemId:'i',userId:actor,type:'ADJUSTMENT',quantity:'-2',beforeQty:'5',afterQty:'3'}}},
];
describe('inventory recovery response validation',()=>{
  it.each(cases)('accepts an exact $op outcome and rejects wrong tenant, status and missing result', c=>{
    expect(valid(c.op,c.path,c.status,c.request,c.response,hotel,actor)).toBe(true);
    expect(valid(c.op,c.path,202,c.request,c.response,hotel,actor)).toBe(false);
    expect(valid(c.op,c.path,c.status,c.request,{},hotel,actor)).toBe(false);
    expect(valid(c.op,c.path,c.status,c.request,c.response,'other',actor)).toBe(false);
  });
  it('rejects altered item, actor, total, nonfinite amounts and incorrect stock movement',()=>{
    const p=cases[1];
    for(const change of [{inventoryItemId:'other'},{createdById:'other'},{totalCost:'0.37'},{quantity:'NaN'},{createdAt:'bad'}]) expect(valid(p.op,p.path,p.status,p.request,{...p.response,...change},hotel,actor)).toBe(false);
    const a=cases[3]; expect(valid(a.op,a.path,a.status,a.request,{ok:true,movement:{...a.response.movement,quantity:'2'}},hotel,actor)).toBe(false);
  });
  it('checks selected staff or manual accountability without assuming the staff department',()=>{
    const w=cases[2]; const req={inventoryItemId:'i',quantity:1,reason:'SPOILAGE',accountableUserId:'staff'};
    const res={...w.response,accountableUserId:'staff',accountableName:'Chef',department:'Kitchen'};
    expect(valid(w.op,w.path,w.status,req,res,hotel,actor)).toBe(true);
    expect(valid(w.op,w.path,w.status,req,{...res,accountableUserId:'other'},hotel,actor)).toBe(false);
    expect(valid(w.op,w.path,w.status,{...req,department:'Bar'},res,hotel,actor)).toBe(false);
  });
});
