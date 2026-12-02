#!/usr/bin/env node
// Runs only inside the CI disposable cluster. Never use an ambient database URL.
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, readlinkSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import bcrypt from 'bcryptjs';
import puppeteer from 'puppeteer-core';

const root = path.resolve(process.cwd(), '..');
if (readFileSync(path.join(root, 'DISPOSABLE'), 'utf8').trim() !== 'DISPOSABLE_HOTEL_SAAS_ONLY') throw Error('Refusing unmarked database');
const pidFile = readFileSync(path.join(root, 'pgdata/postmaster.pid'), 'utf8').split('\n');
const pid = Number(pidFile[0]);
if (!Number.isSafeInteger(pid) || pid < 1 || pidFile[1] !== path.join(root, 'pgdata') || pidFile[3] !== '55434') throw Error('Refusing unexpected database identity');
const row = readFileSync('/proc/net/tcp', 'utf8').split('\n').map(line => line.trim().split(/\s+/)).find(fields => fields[1] === '0100007F:D88A' && fields[3] === '0A');
if (!row || !readdirSync(`/proc/${pid}/fd`).some(fd => { try { return readlinkSync(`/proc/${pid}/fd/${fd}`) === `socket:[${row[9]}]`; } catch { return false; } })) throw Error('Refusing unverified TCP listener');
const db = new Client({ host: root, port: 55434, user: 'postgres', database: 'hotel_saas_disposable_audit' });
await db.connect();
if ((await db.query('SHOW data_directory')).rows[0].data_directory !== path.join(root, 'pgdata')) throw Error('Refusing mismatched data directory');
const fixture = JSON.parse(readFileSync(path.join(root, 'fixtures.json'), 'utf8'));
const email = `visual-${randomUUID()}@example.invalid`, password = 'Fictional-Visual-Password-934!';
const id = randomUUID();
await db.query('INSERT INTO "User" (id,name,email,"passwordHash","isActive","platformRole","updatedAt") VALUES ($1,$2,$3,$4,true,$5,now())', [id,'Visual Test Owner',email,await bcrypt.hash(password,10),'PLATFORM_SUPER_ADMIN']);
await db.query('INSERT INTO "HotelMembership" (id,"userId","hotelId",role,status,"createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,now(),now())', [randomUUID(), id, fixture.hotels.a.id, 'HOTEL_OWNER', 'ACTIVE']);
const base = 'http://127.0.0.1:3198';
const url = 'postgresql://hotel_saas_runtime@127.0.0.1:55434/hotel_saas_disposable_audit';
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3198'], { cwd:process.cwd(), env:{ PATH:process.env.PATH, HOME:process.env.HOME, NODE_ENV:'production', DATABASE_URL:url, DIRECT_URL:url, SAAS_ENVIRONMENT:'saas', SAAS_DATABASE_IDENTIFIER:'hotel_saas_disposable_audit', NEXTAUTH_URL:base, NEXTAUTH_SECRET:'fictional-disposable-visual-test-secret', NEXT_TELEMETRY_DISABLED:'1', PRISMA_QUERY_ENGINE_LIBRARY:path.resolve('node_modules/.prisma/client/libquery_engine.so.node') }, stdio:['ignore','pipe','pipe'] });
let serverLog=''; server.stdout.on('data', chunk => {serverLog += chunk}); server.stderr.on('data', chunk => {serverLog += chunk});
let browser;
try {
  for (let i=0; i<150; i++) { if (server.exitCode !== null) throw Error(`Server exited: ${serverLog.slice(-2000)}`); try { if ((await fetch(`${base}/api/auth/csrf`)).ok) break; } catch {} await new Promise(r=>setTimeout(r,100)); if (i===149) throw Error('Server did not start'); }
  const chrome = process.env.CHROME_PATH || '/usr/bin/google-chrome';
  browser = await puppeteer.launch({executablePath:chrome, args:['--no-sandbox','--disable-dev-shm-usage'], headless:true});
  const page = await browser.newPage();
  await page.setViewport({width:1440,height:900});
  await page.goto(`${base}/login`, {waitUntil:'networkidle2'});
  await page.type('input[type=email]',email); await page.type('input[type=password]',password);
  await Promise.all([page.waitForNavigation({waitUntil:'networkidle2',timeout:30000}), page.click('button[type=submit]')]);
  await page.waitForFunction(() => location.pathname === '/select-hotel', {timeout:30000});
  await page.waitForSelector('a[href="/platform"]', {timeout:30000});
  const enter = await page.waitForSelector('button.btn-secondary', {timeout:30000});
  if (!enter) throw Error('Hotel workspace choice missing');
  await enter.click();
  await page.waitForFunction(() => location.pathname === '/dashboard', {timeout:30000});
  const routes = ['/dashboard','/dashboard/front-desk','/dashboard/reservations','/dashboard/rooms','/dashboard/guests','/dashboard/housekeeping','/dashboard/maintenance','/dashboard/restaurant','/dashboard/inventory','/dashboard/expenses','/dashboard/reports','/dashboard/staff','/dashboard/subscription','/dashboard/settings','/dashboard/settings/pricing','/dashboard/settings/meals','/dashboard/settings/branding','/dashboard/audit','/platform'];
  const screens = [['desktop',1440,900],['tablet',768,1024],['mobile',375,812]];
  const out = path.resolve(root,'ui-audit'); mkdirSync(out,{recursive:true});
  const results=[];
  for (const [viewport,width,height] of screens) {
    await page.setViewport({width,height});
    for (const route of routes) {
      await page.goto(base+route,{waitUntil:'networkidle2',timeout:45000});
      const info = await page.evaluate(() => ({path:location.pathname, width:innerWidth, scroll:document.documentElement.scrollWidth, heading:document.querySelector('main h1')?.textContent?.trim() || '', body:document.body.innerText.slice(0,1000)}));
      const file = `${viewport}-${route.replaceAll('/','-').replace(/^-/, '')}.png`;
      await page.screenshot({path:path.join(out,file),fullPage:true});
      const issues = [];
      if(info.path !== route) issues.push(`redirected to ${info.path}`);
      if(!info.heading) issues.push('missing heading');
      if(info.scroll > width + 2) issues.push(`horizontal overflow ${info.scroll}px`);
      if(/Something went wrong|Access Denied|temporarily unavailable/i.test(info.body)) issues.push('error or access-denied state');
      results.push({viewport,route,heading:info.heading,issues,file}); console.log(JSON.stringify(results.at(-1)));
    }
  }
  // Exercise representative real dialogs without submitting data. Screenshots
  // cover scrollability and layout at each viewport; no fake figures are added.
  const dialogs = [
    ['/dashboard/front-desk','Walk-in','New Reservation'],
    ['/dashboard/rooms','Add Room','Add Room'],
    ['/dashboard/maintenance','New Ticket','New Maintenance Ticket'],
    ['/dashboard/inventory','Add Item','Add Inventory Item'],
    ['/dashboard/expenses','Add Expense','Add Expense'],
    ['/dashboard/staff','Add Staff Member','Add Staff Member'],
  ];
  for (const [viewport,width,height] of screens) {
    await page.setViewport({width,height});
    for (const [route,button,heading] of dialogs) {
      await page.goto(base+route,{waitUntil:'networkidle2',timeout:45000});
      const clicked = await page.evaluate(label => {
        const match = [...document.querySelectorAll('button')].find(el => el.textContent?.trim() === label && !el.disabled);
        if (!match) return false; match.click(); return true;
      }, button);
      if (!clicked) throw Error(`Missing enabled ${button} on ${route} (${viewport})`);
      await page.waitForFunction(title => [...document.querySelectorAll('.fixed.inset-0 h2')].some(el => el.textContent?.trim() === title), {}, heading);
      const modal = await page.evaluate(title => {
        const h = [...document.querySelectorAll('.fixed.inset-0 h2')].find(el => el.textContent?.trim() === title);
        const box = h?.closest('.card'); if (!box) return null;
        const r=box.getBoundingClientRect();
        return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,scrollHeight:box.scrollHeight,clientHeight:box.clientHeight};
      }, heading);
      const issues=[];
      if (!modal || modal.left < -1 || modal.right > width+1 || modal.top < -1 || modal.bottom > height+1) issues.push('dialog extends beyond viewport');
      const file=`${viewport}-dialog-${route.replaceAll('/','-').replace(/^-/, '')}.png`;
      await page.screenshot({path:path.join(out,file),fullPage:true});
      results.push({viewport,route,heading:`Dialog: ${heading}`,issues,file}); console.log(JSON.stringify(results.at(-1)));
      // Revisit the page to discard unsaved state; never submit the form.
    }
  }
  writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));
  const failures=results.filter(r=>r.issues.length);
  if(failures.length) throw Error(`${failures.length} visual audit screens need review; see results.json`);
} catch (error) { console.error('Visual audit failed:', error instanceof Error ? error.message : 'Unknown error'); throw error; } finally { if(browser) await browser.close(); server.kill('SIGTERM'); await db.end(); if(serverLog) writeFileSync(path.join(root,'ui-server.log'),serverLog); }
