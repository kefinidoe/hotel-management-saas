// @vitest-environment jsdom
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { RefundOperation } from "@/lib/refunds/service";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Candidate from "@/proposals/financial-engine/ClosedFolioRefundCandidate";
import { proposedPostgresRefundStore } from "@/proposals/financial-engine/postgres-store";
import { createRefundSandbox } from "@/proposals/financial-engine/sandbox-provider";
import { createProposedRefundHandlers } from "@/proposals/financial-engine/refund-mutation-handler";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ hotelId: "hotel", userId: "manager", role: "MANAGER" }));
vi.mock("@/lib/authz", async () => {
  const { NextResponse } = await import("next/server");
  return { getTenantFromRoute: async () => auth, requireRole: (role: string, allowed: string[]) => allowed.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"] } };
});
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `refund_journey_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
const sandbox = createRefundSandbox("test-only-key-not-a-real-provider-secret");
const props = { hotelId: "hotel", actorId: "manager", folioId: "folio", payments: [{ id: "payment", label: "Original payment" }] };
let mode: "lost-handler" | "lost-provider";
let posts: Array<{ path: string; body: string; key: string | null }>;
let dispatch: Mock<(op: RefundOperation) => Promise<unknown>>, lookup: Mock<(op: RefundOperation) => Promise<unknown>>;
const storageKey = "hms:pending-refund:v1:hotel:manager";
beforeAll(async () => {
  if (!enabled) return;
  vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000"); vi.stubEnv("FINANCIAL_REVISIONS_ENABLED", "false");
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const result = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(result[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TABLE "Reservation" (id text PRIMARY KEY, "hotelId" text NOT NULL, "ledgerRevision" bigint NOT NULL DEFAULT 0, UNIQUE(id,"hotelId"))`,
    `CREATE TYPE "FolioItemType" AS ENUM ('ROOM_CHARGE','RESTAURANT','LAUNDRY','OTHER_SERVICE','DISCOUNT','TAX')`,
    `CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','COMPLETED','FAILED','REFUNDED')`,
    `CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, "guestId" text NOT NULL, "reservationId" text, "isClosed" boolean NOT NULL DEFAULT true, "createdAt" timestamp DEFAULT now(), "updatedAt" timestamp DEFAULT now(), UNIQUE(id,"hotelId"))`,
    `CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL, type "FolioItemType" NOT NULL DEFAULT 'ROOM_CHARGE',description text NOT NULL DEFAULT 'Original',quantity int NOT NULL DEFAULT 1,"unitPrice" numeric(10,2) NOT NULL DEFAULT 0,"taxRate" numeric(5,2) NOT NULL DEFAULT 0,total numeric(10,2) NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "FolioAdjustment" (id text PRIMARY KEY,"hotelId" text NOT NULL,"folioId" text NOT NULL,"sourceItemId" text NOT NULL,"postingItemId" text NOT NULL UNIQUE,amount numeric(10,2) NOT NULL,reason text NOT NULL,"actorId" text NOT NULL,"idempotencyKey" text NOT NULL,"requestFingerprint" text NOT NULL,"createdAt" timestamptz NOT NULL DEFAULT now(),UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "PaymentMethod" (id text PRIMARY KEY,"hotelId" text NOT NULL)`,
    `INSERT INTO "PaymentMethod" VALUES ('cash','hotel')`,
    `CREATE TABLE "Payment" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "paymentMethodId" text NOT NULL, amount numeric(10,2) NOT NULL, reference text, "normalizedReference" text, "reversalReason" text, "idempotencyKey" text, "requestFingerprint" text, status "PaymentStatus" NOT NULL, "cashierId" text NOT NULL, "createdAt" timestamp DEFAULT now(), "reversalOfId" text UNIQUE, "refundOperationId" text UNIQUE, "refundCurrency" text, UNIQUE(id,"hotelId"), UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "StripeCapturedPayment" ("hotelId" text NOT NULL,"folioId" text NOT NULL,"paymentId" text NOT NULL,"stripeAccountId" text NOT NULL,"chargeId" text NOT NULL,currency text NOT NULL,"minorUnitExponent" smallint NOT NULL,"capturedMinor" bigint NOT NULL,"sourceEvidenceDigest" text NOT NULL,"sourceEvidenceReference" text NOT NULL, PRIMARY KEY ("hotelId","paymentId"))`,
    `CREATE TABLE "RefundOperation" (id text PRIMARY KEY, "hotelId" text NOT NULL, "folioId" text NOT NULL, "originalPaymentId" text NOT NULL, amount numeric(10,2) NOT NULL, currency text NOT NULL, "actorId" text NOT NULL, reason text NOT NULL, "idempotencyKey" text NOT NULL, "requestFingerprint" text NOT NULL, provider text NOT NULL, "providerKey" text NOT NULL, state text NOT NULL, "verifiedNoDisbursement" boolean NOT NULL DEFAULT false, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(), UNIQUE("hotelId","idempotencyKey"))`,
    `CREATE TABLE "RefundEvent" (id text PRIMARY KEY, "refundOperationId" text NOT NULL, "hotelId" text NOT NULL, "folioId" text NOT NULL, "actorId" text NOT NULL, "fromState" text, "toState" text NOT NULL, "eventKey" text NOT NULL, "providerReference" text, "evidenceDigest" text, "evidenceReference" text, UNIQUE("hotelId","eventKey"))`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY, "hotelId" text, "userId" text, action text NOT NULL, entity text NOT NULL, "entityId" text, metadata jsonb, "ipAddress" text, "createdAt" timestamp NOT NULL DEFAULT now())`,
  ]) await db.$executeRawUnsafe(sql);
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  auth.hotelId = "hotel"; auth.userId = "manager"; auth.role = "MANAGER"; localStorage.clear(); posts = []; mode = "lost-handler";
  await db.$executeRawUnsafe('TRUNCATE "StripeCapturedPayment", "FolioAdjustment", "AuditLog", "RefundEvent", "RefundOperation", "Payment", "Folio", "FolioItem", "Reservation"');
  await db.$executeRawUnsafe(`INSERT INTO "Reservation" (id,"hotelId") VALUES ('stay','hotel')`);
  await db.$executeRawUnsafe(`INSERT INTO "Folio" (id,"hotelId","guestId","reservationId") VALUES ('folio','hotel','guest','stay')`);
  await db.$executeRawUnsafe(`INSERT INTO "FolioItem" (id,"folioId",total) VALUES ('charge','folio',0)`);
  await db.$executeRawUnsafe(`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","refundCurrency") VALUES ('payment','hotel','folio','cash',100,'COMPLETED','manager','KES')`);
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<unknown>) => callback({ name: "fixture-only" }) } });
  let proof: unknown;
  dispatch = vi.fn(async (op: RefundOperation) => { proof = sandbox.simulate(op, { kind: "SUCCEEDED", providerEventId: "journey-success", providerReference: "fixture-reference" }); if (mode === "lost-provider") throw new Error("provider response lost"); return proof; });
  lookup = vi.fn(async (_op: RefundOperation) => proof);
  const provider = { dispatch, lookup };
  const binding = { providerName: "test-only", currency: "KES", provider };
  const handlers = createProposedRefundHandlers({ store: proposedPostgresRefundStore(db, sandbox.verify), resolveForPayment: async () => binding, resolveForOperation: async () => binding });
  let loseFirst = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers); headers.set("origin", "http://localhost:3000");
    const req = new Request(`http://localhost:3000${url}`, { ...init, headers });
    posts.push({ path: url, body: init?.body as string, key: headers.get("idempotency-key") });
    const params = { params: Promise.resolve({ id: "folio" }) };
    const response = url.endsWith("/reconcile") ? await handlers.recover(req, params) : await handlers.initiate(req, params);
    if (mode === "lost-handler" && loseFirst) { loseFirst = false; throw new TypeError("response lost after commit"); }
    return response;
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
afterAll(async () => { vi.unstubAllEnvs(); if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
function fill() {
  fireEvent.change(screen.getByLabelText("Original payment"), { target: { value: "payment" } });
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "40" } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Guest credit" } });
  fireEvent.click(screen.getByRole("button", { name: "Initiate refund" }));
}
describe.skipIf(!enabled)("unmounted refund candidate through proposed handler and native handwritten DB", () => {
  it("replays the same body and key after a lost handler response without redispatch", async () => {
    const first = render(<Candidate {...props} />); fill();
    expect((await screen.findByRole("alert")).textContent).toContain("response lost");
    expect(dispatch).toHaveBeenCalledTimes(1); first.unmount(); render(<Candidate {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry exact request" }));
    await screen.findByText(/recorded status SUCCEEDED/);
    expect(posts).toHaveLength(2); expect(posts[1]).toEqual(posts[0]); expect(dispatch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/not proof of external disbursement/)).toBeTruthy();
    expect(localStorage.getItem(storageKey)).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Acknowledge recorded status and clear local recovery" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(await db.$queryRawUnsafe(`SELECT amount::text FROM "Payment" WHERE "refundOperationId" IS NOT NULL`)).toEqual([{ amount: "-40.00" }]);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "RefundOperation"`)).toEqual([{ count: 1 }]);
  });
  it("persists uncertainty and recovers through lookup only, without resending", async () => {
    mode = "lost-provider";
    const first = render(<Candidate {...props} />); fill();
    await screen.findByText(/recorded status UNCONFIRMED/); expect(dispatch).toHaveBeenCalledTimes(1);
    first.unmount(); render(<Candidate {...props} />);
    fireEvent.click(await screen.findByRole("button", { name: "Check recorded status" }));
    await screen.findByText(/recorded status SUCCEEDED/);
    expect(dispatch).toHaveBeenCalledTimes(1); expect(lookup).toHaveBeenCalledTimes(1);
    expect(posts[1].path).toContain("/reconcile"); expect(posts[1].key).toBeNull();
    expect(localStorage.getItem(storageKey)).not.toBeNull();
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "Payment" WHERE "refundOperationId" IS NOT NULL`)).toEqual([{ count: 1 }]);
    expect(await db.$queryRawUnsafe(`SELECT "isClosed" FROM "Folio" WHERE id='folio'`)).toEqual([{ isClosed: true }]);
  });
  it("never dispatches without cross-tab locking or durable local recovery", async () => {
    Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
    const view = render(<Candidate {...props} />); fill();
    expect((await screen.findByRole("alert")).textContent).toContain("Browser coordination is unavailable");
    expect(posts).toHaveLength(0); view.unmount();
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, callback: (lock: unknown) => Promise<unknown>) => callback({}) } });
    render(<Candidate {...props} />);
    const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("storage failure"); });
    try { fill(); expect((await screen.findByRole("alert")).textContent).toContain("No request was sent"); expect(posts).toHaveLength(0); expect(dispatch).not.toHaveBeenCalled(); }
    finally { fail.mockRestore(); }
  });
  it("blocks malformed saved state without discarding it", async () => {
    localStorage.setItem(storageKey, "{broken"); render(<Candidate {...props} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Saved refund request is unavailable or invalid");
    expect((screen.getByRole("button", { name: "Initiate refund" }) as HTMLButtonElement).disabled).toBe(true);
    expect(localStorage.getItem(storageKey)).toBe("{broken"); expect(posts).toHaveLength(0);
  });
});
