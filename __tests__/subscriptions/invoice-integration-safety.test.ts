import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { unzipSync, strFromU8 } from "fflate";
import { buildTenantExportWorkbook } from "@/lib/subscription-export";

const m = vi.hoisted(() => ({ transaction: vi.fn(), query: vi.fn(), find: vi.fn(), latest: vi.fn(), create: vi.fn(), list: vi.fn(), audit: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: m.transaction } }));
import { generateNextInvoiceNumber, issueSubscriptionInvoice, InvoiceIntegrityError, getBillingHistoryForHotel, serializeSubscriptionInvoice } from "@/lib/subscription-invoices";
import { hotelStatusForSubscription, subscriptionStatusForHotel } from "@/lib/platform-lifecycle";
import { SubscriptionStatus } from "@/lib/plans";
import { HotelStatus } from "@prisma/client";

beforeEach(() => {
  vi.resetAllMocks();
  m.query.mockResolvedValue([]);
  m.latest.mockResolvedValue(null);
  m.find.mockResolvedValue({ id: "sub", hotelId: "hotel", planId: "BAND_1_10", currency: "USD", billingInterval: "MONTHLY", amount: new Prisma.Decimal("10.00"), currentPeriodEndsAt: null });
  m.list.mockResolvedValue([]);
  m.create.mockImplementation(async ({ data }) => ({ id: "inv", ...data }));
  m.audit.mockResolvedValue({ id: "audit" });
  m.transaction.mockImplementation(async cb => cb({ $queryRaw: m.query, subscription: { findUnique: m.find }, subscriptionInvoice: { findFirst: m.latest, findMany: m.list, create: m.create }, auditLog: { create: m.audit } }));
});

describe("integrated subscription billing safety", () => {
  it.each([SubscriptionStatus.RESTRICTED, SubscriptionStatus.READ_ONLY])( "preserves %s when enabling a hotel", status => {
    expect(hotelStatusForSubscription(status)).toBe(HotelStatus.ACTIVE);
    expect(subscriptionStatusForHotel(HotelStatus.ACTIVE, status)).toBe(status);
  });
  it("locks and atomically audits a correctly denominated invoice", async () => {
    const invoice = await issueSubscriptionInvoice({ hotelId: "hotel", adminUserId: "admin", adminRole: "PLATFORM_SUPER_ADMIN", amount: 12.25, taxAmount: 0.25, now: new Date("2026-06-01Z") });
    expect(invoice).toMatchObject({ amount: 12.5, currency: "USD", status: "ISSUED" });
    expect(m.query.mock.calls.slice(0, 2).map(call => call[0].join(""))).toEqual([expect.stringContaining('"Hotel"'), expect.stringContaining('"Subscription"')]);
    expect(m.audit).toHaveBeenCalledOnce();
  });
  it("refuses unknown currency and out-of-range totals before writing", async () => {
    m.find.mockResolvedValueOnce({ currency: "EUR" });
    await expect(issueSubscriptionInvoice({ hotelId: "hotel", adminUserId: "admin", adminRole: "admin" })).rejects.toBeInstanceOf(InvoiceIntegrityError);
    await expect(issueSubscriptionInvoice({ hotelId: "hotel", adminUserId: "admin", adminRole: "admin", amount: 99999999.99, taxAmount: 0.01 })).rejects.toBeInstanceOf(InvoiceIntegrityError);
    expect(m.create).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
  });
  it("rejects corrupt persisted subscription amount before issuing an invoice", async () => {
    m.query.mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "sub" }]);
    await expect(issueSubscriptionInvoice({ hotelId: "hotel", adminUserId: "admin", adminRole: "admin" })).rejects.toBeInstanceOf(InvoiceIntegrityError);
    expect(m.create).not.toHaveBeenCalled(); expect(m.audit).not.toHaveBeenCalled();
  });
  it("does not infer legacy receipt currency from the current subscription", async () => {
    const records = await getBillingHistoryForHotel("hotel", { id: "sub", planId: "BAND_1_10", currency: "USD", metadata: { payments: [
      { referenceCode: "old", amountPaid: 123, recordedAt: "2025-01-01T00:00:00Z" },
      { referenceCode: "new", amountPaid: 25, currency: "KES", recordedAt: "2025-02-01T00:00:00Z" },
    ] } });
    expect(records.find(r => r.paymentReference === "OLD")?.currency).toBe("UNVERIFIED");
    expect(records.find(r => r.paymentReference === "NEW")?.currency).toBe("KES");
    expect(m.transaction.mock.calls[0][1]).toEqual({ isolationLevel: "RepeatableRead" });
  });
  it("does not replace malformed legacy amounts or dates with zero or the current time", async () => {
    for (const item of [
      { amountPaid: "NaN", recordedAt: "2025-01-01T00:00:00Z" },
      { amountPaid: 10 }, { amountPaid: null, recordedAt: "2025-01-01T00:00:00Z" },
    ]) await expect(getBillingHistoryForHotel("hotel", { id: "sub", planId: "BAND_1_10", metadata: { payments: [item] } })).rejects.toBeInstanceOf(InvoiceIntegrityError);
  });
  it("rejects corrupt invoice rows and invalid serialized currency or values", async () => {
    m.query.mockResolvedValueOnce([{ id: "bad" }]);
    await expect(getBillingHistoryForHotel("hotel")).rejects.toBeInstanceOf(InvoiceIntegrityError);
    expect(m.list).not.toHaveBeenCalled();
    const base: any = { currency: "USD", subtotal: "10", taxAmount: "0", amount: "10", amountPaid: "0", issuedAt: new Date(), periodStartsAt: new Date(), periodEndsAt: new Date() };
    expect(() => serializeSubscriptionInvoice({ ...base, amount: "NaN" })).toThrow(InvoiceIntegrityError);
    expect(() => serializeSubscriptionInvoice({ ...base, currency: "" })).toThrow(InvoiceIntegrityError);
    expect(() => serializeSubscriptionInvoice({ ...base, amountPaid: "-1" })).toThrow(InvoiceIntegrityError);
  });
  it("escapes control characters and literal OOXML escapes in tenant workbooks", () => {
    const data = { exportedAt: "now", hotel: { id: "h", name: "A\u0001_x0041_ & <B>", status: "ACTIVE", currency: "USD" }, subscription: { planName: "Plan", planId: "P", effectiveStatus: "ACTIVE", billingInterval: "MONTHLY" }, rooms: [], guests: [], reservations: [], payments: [], expenses: [], billingHistory: [] };
    const files = unzipSync(buildTenantExportWorkbook(data as any));
    const xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(xml).toContain("A_x0001__x005F_x0041_ &amp; &lt;B&gt;");
    expect(xml).not.toContain("\u0001");
  });
  it("refuses sequence overflow rather than repeating an invoice number", async () => {
    m.latest.mockResolvedValue({ invoiceNumber: "SUB-INV-2026-9999" });
    await expect(generateNextInvoiceNumber({ $queryRaw: m.query, subscriptionInvoice: { findFirst: m.latest } } as any, new Date("2026-01-01Z"))).rejects.toBeInstanceOf(InvoiceIntegrityError);
  });
});
