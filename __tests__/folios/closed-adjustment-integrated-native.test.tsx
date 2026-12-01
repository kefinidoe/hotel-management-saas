// @vitest-environment jsdom
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Candidate from "@/components/frontdesk/ClosedFolioCorrection";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", userId: "manager", role: "MANAGER" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", async () => {
  const { NextResponse } = await import("next/server");
  return { getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: state.role }), requireRole: (role: string, allowed: string[]) => allowed.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"] } };
});
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `correction_integrated_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let post: typeof import("@/app/api/folios/[id]/adjustments/route").POST;
let get: typeof import("@/app/api/folios/[id]/adjustments/route").GET;
let loseFirstPost = false;
const posts: { body: string; key: string | null }[] = [];
const props = { hotelId: "hotel-a", actorId: "manager", folioId: "folio", onVerified: async () => {}, sources: [{ id: "charge", description: "Original room charge" }] };

beforeAll(async () => {
  if (!enabled) return;
  vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000"); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false");
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const result = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(result[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY,"hotelId" text NOT NULL,"guestId" text NOT NULL,"reservationId" text,"isClosed" boolean NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now(),UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY,"folioId" text NOT NULL,type "FolioItemType" NOT NULL,description text NOT NULL,quantity int NOT NULL,"unitPrice" numeric(10,2) NOT NULL,"taxRate" numeric(5,2) NOT NULL,total numeric(10,2) NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY,"hotelId" text NOT NULL)`,
    `INSERT INTO "PaymentMethod" VALUES ('cash','hotel')`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,"paymentMethodId" text NOT NULL DEFAULT 'cash',amount numeric(10,2) NOT NULL,status "PaymentStatus" NOT NULL,"reversalOfId" text)`,
    `CREATE TABLE "FolioAdjustment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,"sourceItemId" text NOT NULL,"postingItemId" text NOT NULL UNIQUE,amount numeric(10,2) NOT NULL,reason text NOT NULL,"actorId" text NOT NULL,"idempotencyKey" text NOT NULL,"requestFingerprint" text NOT NULL,"createdAt" timestamptz NOT NULL DEFAULT now(),UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "RefundOperation" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,state text NOT NULL,"verifiedNoDisbursement" boolean NOT NULL DEFAULT false)`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = db; ({ POST: post, GET: get } = await import("@/app/api/folios/[id]/adjustments/route"));
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel-a"; state.userId = "manager"; state.role = "MANAGER"; posts.length = 0; loseFirstPost = false; localStorage.clear();
  await db.$executeRawUnsafe('TRUNCATE "AuditLog","FolioAdjustment","RefundOperation","Payment","FolioItem","Folio"');
  await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","isClosed") VALUES ('folio','hotel-a','guest',true)`);
  await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",type,description,quantity,"unitPrice","taxRate",total) VALUES ('charge','folio','ROOM_CHARGE','Original',1,100,0,100)`);
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<unknown>) => callback({ name: "fixture-only" }) } });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers); headers.set("origin", "http://localhost:3000");
    const request = new Request(`http://localhost:3000${url}`, { ...init, headers });
    const params = { params: Promise.resolve({ id: "folio" }) };
    if (init?.method === "POST") {
      posts.push({ body: init.body as string, key: headers.get("idempotency-key") });
      const result = await post(request, params);
      if (loseFirstPost) { loseFirstPost = false; throw new TypeError("Lost response after commit"); }
      return result;
    }
    return get(request, params);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
afterAll(async () => { vi.unstubAllEnvs(); if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });

describe.skipIf(!enabled)("integrated manager correction journey against native PostgreSQL", () => {
  it("recovers a lost response after a committed correction without creating a duplicate", async () => {
    loseFirstPost = true;
    const first = render(<Candidate {...props} />);
    await screen.findByText("No recorded corrections.");
    fireEvent.change(screen.getByLabelText("Original charge"), { target: { value: "charge" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "40.00" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Incorrect room charge" } });
    fireEvent.click(screen.getByRole("button", { name: "Record correction" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Correction is unconfirmed");
    expect(posts).toHaveLength(1);
    first.unmount(); render(<Candidate {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry same correction" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Retry same correction" })).toBeNull());
    expect(posts).toHaveLength(2); expect(posts[1]).toEqual(posts[0]);
    expect(screen.getByText(/-40.00 · Incorrect room charge/)).toBeTruthy();
    await waitFor(() => expect(localStorage.getItem("hms:pending-closed-correction:v1:hotel-a:manager")).toBeNull());
    const data = await db.$queryRawUnsafe<Array<{ original: string; adjustments: number; audits: number; closed: boolean }>>(`SELECT (SELECT total::text FROM "FolioItem" WHERE id='charge') AS original,(SELECT count(*)::int FROM "FolioAdjustment") AS adjustments,(SELECT count(*)::int FROM "AuditLog" WHERE action='CLOSED_FOLIO_ADJUSTED') AS audits,(SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed`);
    expect(data[0]).toEqual({ original: "100.00", adjustments: 1, audits: 1, closed: true });
  });
  it("records a credit correction without treating it as a refund or changing the original payment history", async () => {
    await db.$executeRawUnsafe(`UPDATE "FolioItem" SET total=-50 WHERE id='charge'`);
    render(<Candidate {...props} />);
    await screen.findByText("No recorded corrections.");
    expect(screen.getByText(/does not refund or disburse money/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Original charge"), { target: { value: "charge" } });
    fireEvent.change(screen.getByLabelText("Correction direction"), { target: { value: "REDUCE_CREDIT" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Incorrect credit entry" } });
    fireEvent.click(screen.getByRole("button", { name: "Record correction" }));
    expect(await screen.findByText(/20.00 · Incorrect credit entry/)).toBeTruthy();
    await waitFor(() => expect(localStorage.getItem("hms:pending-closed-correction:v1:hotel-a:manager")).toBeNull());
    const result = await db.$queryRawUnsafe<Array<{ original: string; adjustment: string; payments: number; closed: boolean }>>(`SELECT (SELECT total::text FROM "FolioItem" WHERE id='charge') AS original, (SELECT amount::text FROM "FolioAdjustment") AS adjustment, (SELECT count(*)::int FROM "Payment") AS payments, (SELECT "isClosed" FROM "Folio" WHERE id='folio') AS closed`);
    expect(result[0]).toEqual({ original: "-50.00", adjustment: "20.00", payments: 0, closed: true });
  });
  it("allows correction of a definitively rejected first request without discarding uncertain attempts", async () => {
    render(<Candidate {...props} />); await screen.findByText("No recorded corrections.");
    fireEvent.change(screen.getByLabelText("Original charge"), { target: { value: "charge" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "150" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Incorrect room charge" } });
    fireEvent.click(screen.getByRole("button", { name: "Record correction" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Correction was not recorded");
    expect(localStorage.getItem("hms:pending-closed-correction:v1:hotel-a:manager")).toBeNull();
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Record correction" }));
    expect(await screen.findByText(/-10.00 · Incorrect room charge/)).toBeTruthy();
    expect(posts).toHaveLength(2); expect(posts[0].key).not.toBe(posts[1].key);
  });
  it("refuses a correction when browser cross-tab locking is unavailable", async () => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    render(<Candidate {...props} />);
    await screen.findByText("No recorded corrections.");
    fireEvent.change(screen.getByLabelText("Original charge"), { target: { value: "charge" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Incorrect room charge" } });
    fireEvent.click(screen.getByRole("button", { name: "Record correction" }));
    expect((await screen.findByRole("alert")).textContent).toContain("cannot coordinate correction recovery");
    expect(posts).toHaveLength(0); expect(await db.$queryRawUnsafe('SELECT id FROM "FolioAdjustment"')).toHaveLength(0);
  });
  it("blocks new work if historical reads are unavailable and does not equate failure with empty history", async () => {
    await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment" RENAME TO "FolioAdjustment_unavailable"');
    try {
      render(<Candidate {...props} />);
      expect((await screen.findByRole("alert")).textContent).toContain("history is unavailable");
      expect((screen.getByRole("button", { name: "Record correction" }) as HTMLButtonElement).disabled).toBe(true);
      expect(screen.queryByText("No recorded corrections.")).toBeNull();
      expect(posts).toHaveLength(0);
    } finally { await db.$executeRawUnsafe('ALTER TABLE "FolioAdjustment_unavailable" RENAME TO "FolioAdjustment"'); }
  });

  it("never sends when the exact recovery record cannot be persisted", async () => {
    render(<Candidate {...props} />); await screen.findByText("No recorded corrections.");
    fireEvent.change(screen.getByLabelText("Original charge"), { target: { value: "charge" } });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Incorrect room charge" } });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage failure"); });
    try {
      fireEvent.click(screen.getByRole("button", { name: "Record correction" }));
      expect((await screen.findByRole("alert")).textContent).toContain("No correction was sent");
      expect(posts).toHaveLength(0); expect(await db.$queryRawUnsafe('SELECT id FROM "FolioAdjustment"')).toHaveLength(0);
    } finally { setItem.mockRestore(); }
  });
  it("blocks a malformed saved correction rather than discarding it or posting another", async () => {
    localStorage.setItem("hms:pending-closed-correction:v1:hotel-a:manager", "{broken");
    render(<Candidate {...props} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Saved correction is unavailable or invalid");
    expect((screen.getByRole("button", { name: "Record correction" }) as HTMLButtonElement).disabled).toBe(true);
    expect(localStorage.getItem("hms:pending-closed-correction:v1:hotel-a:manager")).toBe("{broken");
    expect(posts).toHaveLength(0);
  });

});
