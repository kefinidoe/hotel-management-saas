import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ query: vi.fn(), find: vi.fn(), update: vi.fn(), audit: vi.fn(), check: vi.fn(), transaction: vi.fn(), admin: vi.fn() }));
vi.mock("@/lib/authz", () => ({ getPlatformAdminFromRoute: m.admin }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: m.transaction } }));
vi.mock("@/lib/subscription-invoices", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/subscription-invoices")>();
  return { ...original, assertInvoiceRowsSafe: m.check };
});
import { InvoiceIntegrityError } from "@/lib/subscription-invoices";
import { PATCH } from "@/app/api/platform/hotels/[id]/subscription/route";

beforeEach(() => {
  vi.resetAllMocks();
  m.admin.mockResolvedValue({ userId: "admin", platformRole: "PLATFORM_BILLING" });
  m.query.mockResolvedValue([]); m.find.mockResolvedValue({ id: "i", invoiceNumber: "N", status: "ISSUED", notes: null });
  m.update.mockResolvedValue({ id: "i", invoiceNumber: "N", status: "VOID" });
  m.transaction.mockImplementation(async cb => cb({ $queryRaw: m.query, subscriptionInvoice: { findFirst: m.find, update: m.update }, auditLog: { create: m.audit } }));
});
const request = () => new Request("http://localhost/api/platform/hotels/h/subscription", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "MARK_INVOICE_VOID", invoiceId: "i", reason: "duplicate invoice" }) });
const params = { params: Promise.resolve({ id: "h" }) };
describe("invoice void integrity", () => {
  it("refuses to mutate or audit corrupt invoice data", async () => {
    m.check.mockRejectedValue(new InvoiceIntegrityError("Subscription invoice data requires review."));
    const res = await PATCH(request(), params);
    expect(res.status).toBe(409); expect((await res.json()).error).toBe("SUBSCRIPTION_REVIEW_REQUIRED");
    expect(m.find).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
  });
  it("checks under lock before voiding and recording audit", async () => {
    const res = await PATCH(request(), params);
    expect(res.status).toBe(200);
    expect(m.query.mock.invocationCallOrder[0]).toBeLessThan(m.check.mock.invocationCallOrder[0]);
    expect(m.check.mock.invocationCallOrder[0]).toBeLessThan(m.update.mock.invocationCallOrder[0]);
    expect(m.audit).toHaveBeenCalledOnce();
  });
});
