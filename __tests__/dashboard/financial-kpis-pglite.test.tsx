import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";

// Real dashboard SQL on a handwritten in-memory schema, not native Prisma,
// migrated tables, production permissions or a concurrent transaction test.
const state = vi.hoisted(() => ({ db: null as any }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: async () => ({ hotelId: "hotel-a", role: "HOTEL_OWNER", hotel: { currency: "KES", name: "Hotel A", slug: "hotel-a", timezone: "UTC" } }) }));
vi.mock("@/lib/permissions", () => ({ ROLE_GROUPS: { ALL_STAFF: ["HOTEL_OWNER"], FINANCIAL_REPORTS: ["HOTEL_OWNER"] }, hasRole: () => true }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  room: { count: async () => 1 }, reservation: { count: async () => 0 }, hotelMembership: { count: async () => 1 }, menuItem: { count: async () => 0 },
  payment: { aggregate: async () => ({ _sum: { amount: 0 } }) },
  $queryRaw: async (parts: TemplateStringsArray, ...values: unknown[]) => {
    const sql = parts.reduce((text, part, index) => text + part + (index < values.length ? `$${index + 1}` : ""), "");
    return (await state.db.query(sql, values)).rows;
  },
} }));
vi.mock("next/link", () => ({ default: () => null }));
import DashboardPage from "@/app/dashboard/page";
function text(node: any): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join(" ");
  return text(node?.props?.children);
}
beforeAll(async () => {
  state.db = new PGlite();
  await state.db.exec(`CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, "reservationId" text);
    CREATE TABLE "Reservation" (id text PRIMARY KEY, "hotelId" text NOT NULL);
    CREATE TABLE "PaymentMethod" (id text PRIMARY KEY, "hotelId" text NOT NULL);
    INSERT INTO "PaymentMethod" VALUES ('cash','hotel-a');
    CREATE TABLE "FolioItem" ("folioId" text NOT NULL, total numeric NOT NULL);
    CREATE TABLE "Payment" ("folioId" text NOT NULL, "hotelId" text NOT NULL, "paymentMethodId" text NOT NULL, "createdAt" timestamp NOT NULL DEFAULT now(), amount numeric NOT NULL, status text NOT NULL);
    INSERT INTO "Folio" VALUES ('debt','hotel-a',null), ('credit','hotel-a',null), ('empty','hotel-a',null), ('foreign','hotel-b',null);
    INSERT INTO "FolioItem" VALUES ('debt',100), ('credit',20), ('foreign',9999);
    INSERT INTO "Payment" ("folioId","hotelId","paymentMethodId",amount,status) VALUES ('debt','hotel-a','cash',50,'COMPLETED'), ('debt','hotel-a','cash',-10,'COMPLETED'),
      ('debt','hotel-a','cash',500,'PENDING'), ('credit','hotel-a','cash',60,'COMPLETED');`);
});
afterAll(async () => { await state.db.close(); state.db = null; });
describe("dashboard per-folio totals on disposable SQL storage", () => {
  it("reports debt and credit separately, including reversals, excluding pending and foreign rows", async () => {
    const content = text(await DashboardPage());
    expect(content).toContain("KES 60");
    expect(content).toContain("KES 40");
    expect(content).not.toContain("KES 9,999");
  });
  it("withholds totals for a foreign payment linked to a local folio", async () => {
    await state.db.exec(`INSERT INTO "Payment" ("folioId","hotelId","paymentMethodId",amount,status) VALUES ('credit','hotel-b','cash',500,'COMPLETED')`);
    try { expect(text(await DashboardPage())).toContain('Financial totals are unavailable'); }
    finally { await state.db.exec(`DELETE FROM "Payment" WHERE "hotelId"='hotel-b'`); }
  });
});
