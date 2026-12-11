// CI-only integration probe. The SQL role and fixtures are fictional and the
// cluster is verified below. Success is NOT an authorization or release audit.
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID, generateKeyPairSync, sign } from 'node:crypto';
import { consentBytes, issueConsentResearch } from '../../proposals/financial-engine/actor-capability/consent-issuer.RESEARCH.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import bcrypt from 'bcryptjs';

const root = process.env.CI_DISPOSABLE_ROOT;
if (process.env.CI !== 'true' || !root || !process.env.RUNNER_TEMP || !root.startsWith(process.env.RUNNER_TEMP + '/hms-ci-disposable-') || readFileSync(path.join(root,'DISPOSABLE'),'utf8').trim() !== 'DISPOSABLE_HOTEL_SAAS_ONLY') throw Error('Unverified CI root');
const work = path.join(root,'runtime-v2');
if (readFileSync(path.join(work,'DISPOSABLE'),'utf8').trim() !== 'DISPOSABLE_HOTEL_SAAS_ONLY') throw Error('Missing runtime marker');
const pidFile = readFileSync(path.join(work,'pgdata/postmaster.pid'),'utf8').split('\n');
const pid = Number(pidFile[0]);
if (!Number.isSafeInteger(pid) || pid < 1 || pidFile[1] !== path.join(work,'pgdata') || pidFile[3] !== '55436') throw Error('Unexpected postmaster');
const socket = readFileSync('/proc/net/tcp','utf8').split('\n').map(line => line.trim().split(/\s+/)).find(fields => fields[1] === '0100007F:D88C' && fields[3] === '0A');
if (!socket || !readdirSync(`/proc/${pid}/fd`).some(fd => { try { return readlinkSync(`/proc/${pid}/fd/${fd}`) === `socket:[${socket[9]}]`; } catch { return false; } })) throw Error('Unexpected TCP listener');
const dbName = 'hotel_saas_disposable_runtime_v2';
const db = new Client({host:work, port:55436, user:'postgres', database:dbName});
const runtime = new Client({host:'127.0.0.1', port:55436, user:'hotel_saas_runtime', database:dbName});
await db.connect();
if ((await db.query('SHOW data_directory')).rows[0].data_directory !== path.join(work,'pgdata')) throw Error('Unexpected data directory');
await runtime.connect();
if ((await runtime.query('SELECT current_user AS name')).rows[0].name !== 'hotel_saas_runtime') throw Error('Wrong runtime identity');

const password = 'Fictional-Only-Password-934!';
const admin = randomUUID(), owner = randomUUID(), h1 = randomUUID(), h2 = randomUUID();
const adminEmail = `${randomUUID()}@example.invalid`, ownerEmail = `${randomUUID()}@example.invalid`;
const hash = await bcrypt.hash(password, 10);
const insertUser = async (id,email,role) => db.query('INSERT INTO "User" (id,name,email,"passwordHash","platformRole","updatedAt") VALUES ($1,$2,$3,$4,$5,now())',[id,'Fictional User',email,hash,role]);
const insertHotel = async (id,slug) => {
  await db.query('INSERT INTO "Hotel" (id,name,slug,status,"updatedAt") VALUES ($1,$2,$3,$4,now())',[id,'Fictional Hotel',slug,'ACTIVE']);
  await db.query('INSERT INTO "Subscription" (id,"hotelId","planId",status,"billingInterval",currency,amount,"currentPeriodStartsAt","currentPeriodEndsAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,now(),now()+interval \'30 days\',now())',[randomUUID(),id,'BAND_1_10','ACTIVE','MONTHLY','KES',3500]);
};
await insertUser(admin,adminEmail,'PLATFORM_SUPER_ADMIN'); await insertUser(owner,ownerEmail,null);
await insertHotel(h1,`a-${randomUUID()}`); await insertHotel(h2,`b-${randomUUID()}`);
await db.query('INSERT INTO "HotelMembership" (id,"userId","hotelId",role,status,"updatedAt") VALUES ($1,$2,$3,$4,$5,now())',[randomUUID(),owner,h1,'HOTEL_OWNER','ACTIVE']);
await db.query('INSERT INTO "Guest" (id,"hotelId","fullName","updatedAt") VALUES ($1,$2,$3,now()),($4,$5,$6,now())',[randomUUID(),h1,'Fictional Visible Guest',randomUUID(),h2,'Fictional Other Guest']);

const dbUrl = `postgresql://hotel_saas_runtime@127.0.0.1:55436/${dbName}`;
const base = 'http://127.0.0.1:3197';
const env = {PATH:process.env.PATH, HOME:process.env.HOME, NODE_ENV:'production', DATABASE_URL:dbUrl, DIRECT_URL:dbUrl, SAAS_ENVIRONMENT:'saas', SAAS_DATABASE_IDENTIFIER:dbName, NEXTAUTH_URL:base, NEXTAUTH_SECRET:'fictional-runtime-test-secret-only', NEXT_TELEMETRY_DISABLED:'1', PRISMA_QUERY_ENGINE_LIBRARY:path.resolve('node_modules/.prisma/client/libquery_engine.so.node')};
const children = [];
function run(command,args,extra={}) {
  const p = spawn(command,args,{cwd:process.cwd(),env:{...env,...extra},detached:true,stdio:['ignore','pipe','pipe']});
  p.output=''; p.stdout.on('data',x=>{p.output+=x}); p.stderr.on('data',x=>{p.output+=x}); children.push(p); return p;
}
function assert(condition,message) { if (!condition) throw Error(message); }
async function waitFor(child,predicate,label) {
  for(let i=0;i<200;i++) { if(child.exitCode!==null) throw Error(`${label} exited: ${child.output.slice(-1800)}`); if(await predicate()) return; await delay(100); }
  throw Error(`${label} timed out: ${child.output.slice(-1800)}`);
}
function jar() { const cookies=new Map(); return { save(r) { for(const raw of r.headers.getSetCookie()) {const pair=raw.split(';')[0],at=pair.indexOf('=');cookies.set(pair.slice(0,at),pair.slice(at+1));} }, header(){return [...cookies].map(([k,v])=>`${k}=${v}`).join('; ')} }; }
async function login(email) {
  const c=jar(); let r=await fetch(`${base}/api/auth/csrf`); c.save(r); const {csrfToken}=await r.json();
  r=await fetch(`${base}/api/auth/callback/credentials`,{method:'POST',redirect:'manual',headers:{cookie:c.header(),'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({csrfToken,email,password,json:'true'})}); c.save(r);
  const session=await fetch(`${base}/api/auth/session`,{headers:{cookie:c.header()}}); assert((await session.json()).user?.email===email,'Real credential sign-in failed'); return c;
}
try {
  // npm start includes the actual Prisma migration-ledger gate.
  const app=run('npm',['start','--','-H','127.0.0.1','-p','3197']);
  await waitFor(app,async()=>{try{return (await fetch(`${base}/api/auth/csrf`)).ok}catch{return false}},'runtime application');
  assert(app.output.includes('Startup migration ledger matches this release'),'Actual npm start ledger gate did not pass');
  const ownerJar=await login(ownerEmail), adminJar=await login(adminEmail);
  let r=await fetch(`${base}/api/guests`,{headers:{cookie:ownerJar.header()}});
  assert(r.status===200,`Tenant guest read failed (${r.status})`); const guests=await r.json();
  assert(guests.some(g=>g.fullName==='Fictional Visible Guest') && !guests.some(g=>g.fullName==='Fictional Other Guest'),'Guest isolation failed');
  r=await fetch(`${base}/api/guests`,{headers:{cookie:`${ownerJar.header()}; active_hotel_id=${h2}`}});
  assert(r.status===403,'Cross-tenant cookie was not denied');
  r=await fetch(`${base}/api/platform/overview`,{headers:{cookie:ownerJar.header()}}); assert(r.status===403,'Owner gained platform access');
  r=await fetch(`${base}/api/platform/overview`,{headers:{cookie:adminJar.header()}}); assert(r.status===200,`Platform read failed (${r.status})`);
  r=await fetch(`${base}/api/platform/hotels/${h1}/subscription`,{method:'PATCH',headers:{cookie:adminJar.header(),origin:base,'content-type':'application/json'},body:JSON.stringify({action:'ACTIVATE_MANUAL_PAYMENT',paymentVerified:true,referenceCode:`CI-${randomUUID()}`,amountPaid:3500,durationDays:30,reason:'Fictional verified payment'})});
  assert(r.status===200,`Manual payment failed (${r.status})`); const payment=await r.json();
  const audit=await db.query('SELECT count(*)::int AS n FROM "AuditLog" WHERE "hotelId"=$1 AND "userId"=$2 AND action=$3',[h1,admin,'PLATFORM_MANUAL_PAYMENT_ACTIVATED']);
  assert(payment.invoiceId && audit.rows[0].n===1,'Payment audit missing');
  const scheduler=run('node',['node_modules/tsx/dist/cli.mjs','scripts/subscription-scheduler.ts'],{SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED:'true',SUBSCRIPTION_EMAIL_ENABLED:'false',SUBSCRIPTION_SCHEDULER_INTERVAL_SECONDS:'3600'});
  await waitFor(scheduler,()=>scheduler.output.includes('subscription_scheduler_tick'),'scheduler');
  const tick=scheduler.output.split('\n').map(line=>{try{return JSON.parse(line)}catch{return null}}).find(x=>x?.event==='subscription_scheduler_tick');
  assert(tick && tick.scanned>=2 && tick.processed===0,'Scheduler did not scan safely with delivery off');
  for (const sql of ['SELECT id FROM public."_prisma_migrations" LIMIT 1','SELECT * FROM public."FolioCorrectionCapacity" LIMIT 1','DELETE FROM public."AuditLog"']) {
    let denied=false; try{await runtime.query(sql)}catch(error){denied=error.code==='42501'} assert(denied,'Expected a runtime privilege denial');
  }
  // Deliberate negative security test: a shared runtime can directly alter a
  // paid invoice and fabricate another actor's audit. This is a privilege
  // boundary demonstration, not evidence of an exposed HTTP endpoint. Both
  // statements use fictional data and must always be rolled back.
  await runtime.query('BEGIN');
  try {
    const altered=await runtime.query('UPDATE public."SubscriptionInvoice" SET amount=1, "amountPaid"=1 WHERE id=$1 RETURNING amount',[payment.invoiceId]);
    assert(altered.rowCount===1 && Number(altered.rows[0].amount)===1,'Expected direct financial mutation to succeed in unsafe candidate');
    await runtime.query('INSERT INTO public."AuditLog" (id,"hotelId","userId",action,entity,"entityId","createdAt") VALUES ($1,$2,$3,$4,$5,$6,now())',[randomUUID(),h1,owner,'CI_FABRICATED_ACTOR','Subscription',h1]);
  } finally { await runtime.query('ROLLBACK'); }
  const restored=await db.query('SELECT amount::text AS amount FROM public."SubscriptionInvoice" WHERE id=$1',[payment.invoiceId]);
  assert(Number(restored.rows[0].amount)===3500,'Unsafe probe did not roll back');
  // Uninstalled research exercise only: after the app journey, install the
  // isolated HMAC audit trigger and use an independently generated user key.
  // This authenticates one fictional audit claim, not the financial write or
  // the real application. No key or registry is provisioned in production.
  await db.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  await db.query(readFileSync('proposals/financial-engine/actor-capability/audit-guard.RESEARCH.sql','utf8'));
  const auditKey=randomBytes(32), userKey=generateKeyPairSync('ed25519');
  await db.query('INSERT INTO audit_actor_research.secret (key) VALUES ($1)',[auditKey]);
  const sub=(await db.query('SELECT id FROM public."Subscription" WHERE "hotelId"=$1',[h1])).rows[0].id;
  await runtime.query('BEGIN');
  try {
    const tx=(await runtime.query(`SELECT txid_current()::text AS txid, ($1::jsonb)::text AS metadata`,[JSON.stringify({reason:'Fictional payment'})])).rows[0];
    const intent={keyId:'fictional-key',exp:Math.floor(Date.now()/1000)+20,nonce:randomBytes(16).toString('hex'),txid:tx.txid,id:randomUUID(),hotelId:h1,action:'PLATFORM_MANUAL_PAYMENT_ACTIVATED',entity:'Subscription',entityId:sub,metadataCanonical:tx.metadata,ipAddress:null,createdAtMs:Date.now()};
    const proof=sign(null,consentBytes(intent),userKey.privateKey);
    const binding=async value=>({actorId:admin,publicKey:userKey.publicKey.export({type:'spki',format:'pem'}),active:true,authorized:value.keyId==='fictional-key' && value.hotelId===h1 && value.subscriptionId===sub && value.action==='PLATFORM_MANUAL_PAYMENT_ACTIVATED'});
    const issued=await issueConsentResearch({intent,signature:proof,resolveAuthorization:binding,key:auditKey});
    await runtime.query(`SELECT set_config('app.audit_exp',$1,true),set_config('app.audit_nonce',$2,true),set_config('app.audit_signature',$3,true)`,[String(intent.exp),intent.nonce,issued.signature]);
    const sql='INSERT INTO public."AuditLog" (id,"hotelId","userId",action,entity,"entityId",metadata,"ipAddress","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)';
    const params=[intent.id,h1,owner,intent.action,intent.entity,sub,intent.metadataCanonical,null,new Date(intent.createdAtMs)];
    await runtime.query('SAVEPOINT forged');
    let denied=false; try {await runtime.query(sql,params)} catch(error) {denied=error.code==='42501'}
    assert(denied,'Altered actor was not rejected by research trigger');
    await runtime.query('ROLLBACK TO SAVEPOINT forged');
    params[2]=issued.actorId;
    await runtime.query(sql,params);
    await runtime.query('COMMIT');
  } catch(error) {await runtime.query('ROLLBACK'); throw error;}
  console.log('PASS: selected runtime login, npm startup, real HTTP authentication/tenant checks, manual payment and delivery-disabled scheduler.');
  console.log('RESEARCH ONLY: a separately generated Ed25519 test key authorized one fictional audit claim against native PostgreSQL.');
  console.log('BLOCKED: runtime can change a financial record and fabricate an audit actor; tenant isolation remains app-enforced; rollout is not approved.');
} finally {
  for(const child of children) { try {process.kill(-child.pid,'SIGTERM')} catch {} }
  await Promise.all(children.map(child=>new Promise(resolve=>{if(child.exitCode!==null)return resolve();child.once('exit',resolve);setTimeout(resolve,3000).unref()})));
  await runtime.end(); await db.end();
}
