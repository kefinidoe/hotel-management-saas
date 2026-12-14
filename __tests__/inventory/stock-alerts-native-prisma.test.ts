import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(()=>({db:null as any,role:'MANAGER',hotelId:'h',userId:'actor',moduleBlocked:false}));
vi.mock('@/lib/prisma',()=>({prisma:state.db}));
vi.mock('@/lib/authz',async()=>{ const {NextResponse}=await import('next/server'); return {
  getTenantFromRoute:async()=>({hotelId:state.hotelId,userId:state.userId,role:state.role}),
  requireRole:(role:string, roles:string[])=>roles.includes(role)?null:NextResponse.json({error:'Forbidden'},{status:403}),
  requireModule:async()=>state.moduleBlocked?NextResponse.json({error:'Unavailable'},{status:403}):null,
  ROLE_GROUPS:{MANAGEMENT:['MANAGER']},
};});
const enabled=process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE==='1';
const schema=`stock_alert_fixture_${randomBytes(8).toString('hex')}`;
let db:PrismaClient;
let sync:typeof import('@/lib/notifications').syncLowStockAlerts;
let refresh:typeof import('@/app/api/inventory/alerts/sync/route').POST;
beforeAll(async()=>{
  if(!enabled) return;
  const admin=new PrismaClient({datasources:{db:{url:'postgresql://disposable@127.0.0.1:55449/postgres'}}});
  try {
    const info=await admin.$queryRaw<Array<{dir:string}>>`SELECT current_setting('data_directory') AS dir`;
    if(path.resolve(info[0].dir)!==path.resolve('.cache/local-pg17/data')) throw new Error('Refusing non-fixture database');
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  db=new PrismaClient({datasources:{db:{url:`postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}`}}});
  await db.$executeRawUnsafe(`CREATE TYPE "NotificationType" AS ENUM ('SYSTEM','RESERVATION','HOUSEKEEPING','MAINTENANCE','STOCK_ALERT','BILLING')`);
  await db.$executeRawUnsafe(`CREATE TABLE "InventoryItem" (id text PRIMARY KEY,"hotelId" text NOT NULL,name text NOT NULL,unit text NOT NULL,"currentStock" numeric(12,2) NOT NULL,"reorderLevel" numeric(12,2) NOT NULL,"isActive" boolean NOT NULL)`);
  await db.$executeRawUnsafe(`CREATE TABLE "Notification" (id text PRIMARY KEY,"hotelId" text NOT NULL,"userId" text,type "NotificationType" NOT NULL,title text NOT NULL,message text NOT NULL,"isRead" boolean NOT NULL DEFAULT false,"createdAt" timestamp NOT NULL DEFAULT now())`);
  state.db=db; sync=(await import('@/lib/notifications')).syncLowStockAlerts;
  refresh=(await import('@/app/api/inventory/alerts/sync/route')).POST;
},30000);
beforeEach(async()=>{
  if(!enabled)return;
  state.role='MANAGER'; state.hotelId='h'; state.userId='actor'; state.moduleBlocked=false;
  await db.$executeRawUnsafe('TRUNCATE "InventoryItem", "Notification"');
  await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" VALUES ('low','h','Rice','g',1.25,2,true),('full','h','Milk','ml',5,2,true),('off','h','Inactive','g',0,2,false),('foreign','other','Foreign','g',0,2,true)`);
});
afterAll(async()=>{if(enabled&&db){await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);await db.$disconnect();}});
describe.skipIf(!enabled)('low-stock alert synchronization on disposable PostgreSQL',()=>{
  it('creates exact tenant-scoped alerts once and raises again after being read',async()=>{
    expect(await sync('h')).toBe(1); expect(await sync('h')).toBe(0);
    const rows=await db.notification.findMany({where:{hotelId:'h'}});
    expect(rows).toHaveLength(1); expect(rows[0].title).toBe('Low stock: Rice'); expect(rows[0].message).toContain('1.25 g');
    await db.notification.update({where:{id:rows[0].id},data:{isRead:true}});
    expect(await sync('h')).toBe(1); expect(await db.notification.count({where:{hotelId:'h'}})).toBe(2);
    expect(await db.notification.count({where:{hotelId:'other'}})).toBe(0);
  });
  it('serializes concurrent synchronizers and prevents duplicate unread alerts',async()=>{
    const outcomes=await Promise.all(Array.from({length:12},()=>sync('h')));
    expect(outcomes.reduce((a,b)=>a+b,0)).toBe(1);
    expect(await db.notification.count({where:{hotelId:'h',isRead:false}})).toBe(1);
  });
  it.each(['currentStock','reorderLevel'])('withholds alerts for NaN %s rather than treating it as zero',async column=>{
    const log=vi.spyOn(console,'error').mockImplementation(()=>{});
    try {
      await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "${column}"='NaN' WHERE id='low'`);
      expect(await sync('h')).toBe(0); expect(await db.notification.count()).toBe(0); expect(log).toHaveBeenCalled();
      await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "${column}"=2 WHERE id='low'`);
      expect(await sync('h')).toBe(1);
    } finally {log.mockRestore();}
  });
  it('allows authorized explicit recovery while withholding failed or stale-context results',async()=>{
    const request=(headers:Record<string,string>={})=>new Request('https://hotel.test/api/inventory/alerts/sync',{method:'POST',headers});
    const headers={'x-expected-hotel-id':'h','x-expected-actor-id':'actor'};
    expect((await refresh(request())).status).toBe(409);
    expect((await refresh(request({...headers,'x-expected-hotel-id':'other'}))).status).toBe(409);
    state.role='WAITER'; expect((await refresh(request(headers))).status).toBe(403); state.role='MANAGER';
    state.moduleBlocked=true; expect((await refresh(request(headers))).status).toBe(403); state.moduleBlocked=false;
    expect(await db.notification.count()).toBe(0);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"='NaN' WHERE id='low'`);
    const log=vi.spyOn(console,'error').mockImplementation(()=>{});
    try { const failed=await refresh(request(headers)); expect(failed.status).toBe(503); expect((await failed.json()).code).toBe('STOCK_ALERT_SYNC_FAILED'); }
    finally {log.mockRestore();}
    expect(await db.notification.count()).toBe(0);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=1 WHERE id='low'`);
    const results=await Promise.all([refresh(request(headers)),refresh(request(headers))]);
    expect(results.map(r=>r.status)).toEqual([200,200]);
    const counts=await Promise.all(results.map(r=>r.json())); expect(counts.reduce((sum,x)=>sum+x.created,0)).toBe(1);
    expect(await db.notification.count()).toBe(1);
  });
  it('deduplicates matching titles in a single batch and rolls back failed writes',async()=>{
    await db.$executeRawUnsafe(`INSERT INTO "InventoryItem" VALUES ('same','h','Rice','g',0,3,true)`);
    await db.$executeRawUnsafe(`ALTER TABLE "Notification" ADD CONSTRAINT fixture_refuse CHECK (type <> 'STOCK_ALERT')`);
    const log=vi.spyOn(console,'error').mockImplementation(()=>{});
    try { expect(await sync('h')).toBe(0); expect(await db.notification.count()).toBe(0); expect(log).toHaveBeenCalled(); }
    finally {log.mockRestore(); await db.$executeRawUnsafe(`ALTER TABLE "Notification" DROP CONSTRAINT fixture_refuse`);}
    expect(await sync('h')).toBe(1); expect(await db.notification.count()).toBe(1);
  });
  it('clears stale low-stock alerts when restocked, disabled, or reorder level drops to zero',async()=>{
    expect(await sync('h')).toBe(1);
    expect(await db.notification.count({where:{hotelId:'h',isRead:false}})).toBe(1);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=10 WHERE id='low'`);
    expect(await sync('h')).toBe(0);
    expect(await db.notification.count({where:{hotelId:'h',isRead:false}})).toBe(0);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "currentStock"=1 WHERE id='low'`);
    expect(await sync('h')).toBe(1);
    await db.$executeRawUnsafe(`UPDATE "InventoryItem" SET "isActive"=false WHERE id='low'`);
    expect(await sync('h')).toBe(0);
    expect(await db.notification.count({where:{hotelId:'h',isRead:false}})).toBe(0);
  });
});
