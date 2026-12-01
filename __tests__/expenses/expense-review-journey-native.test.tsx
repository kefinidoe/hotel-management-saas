// @vitest-environment jsdom
import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import ExpensesClient from "@/components/expenses/ExpensesClient";
const state = vi.hoisted(() => ({ db: null as any, hotelId: "hotel-a", userId: "manager-a", role: "MANAGER" }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/authz", async () => { const { NextResponse } = await import("next/server"); return { getTenantFromRoute: async () => ({ hotelId: state.hotelId, userId: state.userId, role: state.role }), requireRole: (role: string, roles: string[]) => roles.includes(role) ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 }), requireModule: async () => null, ROLE_GROUPS: { MANAGEMENT: ["MANAGER"], ALL_STAFF: ["MANAGER"] } }; });
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `expense_journey_${randomBytes(8).toString("hex")}`;
const storageKey = "hms:pending-mutation:v1:hotel-a:manager-a";
let db: PrismaClient;
let create: typeof import("@/app/api/expenses/route").POST;
let review: typeof import("@/app/api/expenses/[id]/route").PATCH;
let requests: { key: string | null; body: string }[];
let mode: "lost" | "invalid";
const expense = { id: "e1", category: "Supplies", description: "Soap", amount: 5, paymentMethod: "Cash", supplier: null, reference: null, status: "PENDING_APPROVAL" as const, requestedByName: "Manager", createdAt: "2026-11-03T10:00:00.000Z" };
const mount = () => render(<DurableMutationProvider hotelId="hotel-a" actorId="manager-a"><ExpensesClient initialExpenses={[expense]} currentMonth="2026-11" currentUserRole="MANAGER" /></DurableMutationProvider>);
beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try { const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`; if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database"); await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`); } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  for (const sql of [
    `CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING_APPROVAL','APPROVED','REJECTED')`,
    `CREATE TABLE "Expense" (id text PRIMARY KEY,"hotelId" text NOT NULL,category text NOT NULL,description text NOT NULL,amount numeric(10,2) NOT NULL,"paymentMethod" text NOT NULL,supplier text,reference text,status "ExpenseStatus" NOT NULL,"requestedById" text NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "AuditLog" (id text PRIMARY KEY,"hotelId" text,"userId" text,action text NOT NULL,entity text NOT NULL,"entityId" text,metadata jsonb,"ipAddress" text,"createdAt" timestamp NOT NULL DEFAULT now())`,
    `CREATE TABLE "InventoryRequest" (id text PRIMARY KEY,"hotelId" text NOT NULL,operation text NOT NULL,"requestKey" text NOT NULL,fingerprint text NOT NULL,response jsonb NOT NULL,"statusCode" integer NOT NULL,"createdAt" timestamp NOT NULL DEFAULT now(),UNIQUE("hotelId",operation,"requestKey"))`,
  ]) await db.$executeRawUnsafe(sql);
  state.db = db; create = (await import("@/app/api/expenses/route")).POST; review = (await import("@/app/api/expenses/[id]/route")).PATCH;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  state.hotelId = "hotel-a"; state.userId = "manager-a"; state.role = "MANAGER"; mode = "lost"; requests = []; localStorage.clear();
  await db.$executeRawUnsafe('TRUNCATE "Expense", "AuditLog", "InventoryRequest"');
  await db.$executeRawUnsafe(`INSERT INTO "Expense" (id,"hotelId",category,description,amount,"paymentMethod",status,"requestedById") VALUES ('e1','hotel-a','Supplies','Soap',5,'Cash','PENDING_APPROVAL','manager-a')`);
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (_name: string, _options: unknown, fn: (lock: unknown) => Promise<unknown>) => fn({}) } });
  let first = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== "/api/expenses/e1" && url !== "/api/expenses") throw new Error("Unexpected request");
    const req = new Request(`http://localhost${url}`, init); requests.push({ key: req.headers.get("idempotency-key"), body: init?.body as string });
    const response = url === "/api/expenses" ? await create(req) : await review(req, { params: Promise.resolve({ id: "e1" }) });
    if (first) { first = false; if (mode === "lost") throw new TypeError("Lost committed response"); return new Response(JSON.stringify({ id: "wrong", status: "APPROVED" }), { status: url === "/api/expenses" ? 201 : 200, headers: { "content-type": "application/json" } }); }
    return response;
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } });
describe.skipIf(!enabled)("expense review actual client/provider/handler journey on handwritten PostgreSQL", () => {
  it.each(["lost", "invalid"] as const)("recovers a %s creation response using the same request and preserves one pending expense", async variant => {
    mode = variant; const view = mount();
    await waitFor(() => expect((screen.getByRole("button", { name: "Add Expense" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Add Expense" }));
    const inputs = view.container.querySelectorAll("form input");
    fireEvent.change(inputs[0], { target: { value: "Supplies" } });
    fireEvent.change(inputs[1], { target: { value: "New detergent" } });
    fireEvent.change(inputs[2], { target: { value: "12.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit for Approval" }));
    await screen.findByRole("button", { name: "Retry saved request" });
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(localStorage.getItem(storageKey)).toBeTruthy();
    expect((await screen.findByRole("button", { name: "Submit for Approval" }) as HTMLButtonElement).disabled).toBe(true);
    view.unmount(); mount();
    expect((await screen.findByRole("button", { name: "Add Expense" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Retry saved request" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(requests).toHaveLength(2); expect(requests[0]).toEqual(requests[1]);
    expect(await db.$queryRawUnsafe(`SELECT description,status::text FROM "Expense" WHERE description='New detergent'`)).toEqual([{ description: "New detergent", status: "PENDING_APPROVAL" }]);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "InventoryRequest" WHERE operation='EXPENSE_CREATE'`)).toEqual([{ count: 1 }]);
  });
  it.each(["lost", "invalid"] as const)("recovers %s success response without a second decision or audit", async variant => {
    mode = variant; const view = mount();
    await waitFor(() => expect((screen.getByRole("button", { name: "Approve Soap" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Approve Soap" }));
    await screen.findByRole("button", { name: "Retry saved request" });
    await waitFor(() => expect(screen.getByText(/use the recovery panel/)).toBeTruthy());
    const saved = localStorage.getItem(storageKey); expect(saved).toBeTruthy();
    expect((screen.getByRole("button", { name: "Reject Soap" }) as HTMLButtonElement).disabled).toBe(true);
    view.unmount(); mount();
    expect(await screen.findByRole("button", { name: "Retry saved request" })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Approve Soap" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Retry saved request" }));
    await waitFor(() => expect(localStorage.getItem(storageKey)).toBeNull());
    expect(requests).toHaveLength(2); expect(requests[0]).toEqual(requests[1]);
    expect(await db.$queryRawUnsafe(`SELECT status::text FROM "Expense" WHERE id='e1'`)).toEqual([{ status: "APPROVED" }]);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "AuditLog" WHERE action='EXPENSE_REVIEWED'`)).toEqual([{ count: 1 }]);
    expect(await db.$queryRawUnsafe(`SELECT count(*)::int AS count FROM "InventoryRequest"`)).toEqual([{ count: 1 }]);
  });
});
