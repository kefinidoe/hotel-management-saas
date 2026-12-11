import { beforeEach, describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), query: vi.fn(), hotelFind: vi.fn(), hotelUpdate: vi.fn(), subFind: vi.fn(), subUpdate: vi.fn(), invoiceFind: vi.fn(), invoiceUpdate: vi.fn(), invoiceCreate: vi.fn(), audit: vi.fn(), queue: vi.fn() }));
vi.mock("@prisma/client", async () => {
  const { default: D } = await import("decimal.js");
  return { Prisma: { Decimal: D }, PlatformRole: { PLATFORM_SUPER_ADMIN: "PLATFORM_SUPER_ADMIN", PLATFORM_BILLING: "PLATFORM_BILLING", PLATFORM_SUPPORT: "PLATFORM_SUPPORT" } };
});
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/subscription-email/queue-payment", () => ({ queueManualPaymentNotice: mocks.queue }));
import { activateManualSubscription, ManualPaymentConflictError, InvoiceSettlementConflictError, ManualActivationForbiddenError, ManualSubscriptionIntegrityError, ManualSubscriptionNotFoundError } from "@/lib/activate-manual-subscription";
import { manualSubscriptionPaymentSchema } from "@/lib/manual-subscription-payment";

const now = new Date("2026-03-01T00:00:00Z");
const admin = { userId: "a", platformRole: "PLATFORM_BILLING" };
const input = { action: "ACTIVATE_MANUAL_PAYMENT" as const, paymentVerified: true as const, invoiceId: "i", referenceCode: "REF-123", amountPaid: 3500, durationDays: 30, reason: "Verified bank record" };
const subscription = () => ({ id: "s", hotelId: "h", planId: "BAND_1_10", billingInterval: "MONTHLY", currency: "KES", status: "ACTIVE", currentPeriodStartsAt: new Date("2026-01-01Z"), currentPeriodEndsAt: new Date("2026-04-01Z"), metadata: { payments: [] } });
const invoice = () => ({ id: "i", hotelId: "h", subscriptionId: "s", invoiceNumber: "INV-1", status: "ISSUED", amount: new Decimal(3500), amountPaid: new Decimal(0), paymentReference: null, paidAt: null, planId: "BAND_1_10", billingInterval: "MONTHLY", currency: "KES", periodStartsAt: new Date("2026-04-01Z"), periodEndsAt: new Date("2026-05-01Z") });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.query.mockImplementation(async (parts: TemplateStringsArray) => parts.join("").includes('FROM "User"') ? [{ isActive: true, platformRole: "PLATFORM_BILLING" }] : parts.join("").includes("SELECT EXISTS") ? [{ duplicate: false }] : []);
  mocks.hotelFind.mockResolvedValue({ status: "ACTIVE" }); mocks.subFind.mockResolvedValue(subscription()); mocks.invoiceFind.mockResolvedValue(invoice());
  mocks.subUpdate.mockImplementation(async ({ data }) => ({ ...subscription(), ...data }));
  mocks.invoiceUpdate.mockImplementation(async ({ data }) => ({ ...invoice(), ...data }));
  mocks.transaction.mockImplementation(async cb => cb({ $queryRaw: mocks.query, hotel: { findUnique: mocks.hotelFind, update: mocks.hotelUpdate }, subscription: { findUnique: mocks.subFind, update: mocks.subUpdate }, subscriptionInvoice: { findFirst: mocks.invoiceFind, update: mocks.invoiceUpdate, create: mocks.invoiceCreate }, auditLog: { create: mocks.audit } }));
});

describe("manual invoice settlement", () => {
  it("requires explicit attestation and normalizes reference", () => {
    expect(manualSubscriptionPaymentSchema.safeParse({ ...input, paymentVerified: false }).success).toBe(false);
    expect(manualSubscriptionPaymentSchema.parse({ ...input, referenceCode: " ref-123 " }).referenceCode).toBe("REF-123");
  });
  it("uses the locked invoice's amount and period, updates it and audits in the transaction", async () => {
    const result = await activateManualSubscription("h", admin, input, now);
    expect(result.invoiceId).toBe("i"); expect(result.invoiceNumber).toBe("INV-1");
    expect(mocks.invoiceFind).toHaveBeenCalledWith({ where: { id: "i", hotelId: "h", subscriptionId: "s" } });
    expect(mocks.invoiceCreate).not.toHaveBeenCalled();
    expect(mocks.invoiceUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "PAID", paymentReference: "REF-123", recordedByUserId: "a" }) }));
    expect(mocks.subUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ currentPeriodEndsAt: new Date("2026-05-01Z"), metadata: expect.objectContaining({ payments: [expect.objectContaining({ settledInvoiceId: "i", paymentVerification: "ADMIN_ATTESTED" })] }) }) }));
    expect(mocks.audit).toHaveBeenCalledOnce(); expect(mocks.queue).toHaveBeenCalledOnce();
  });
  it.each(["PAID", "VOID"])('refuses an invoice with status %s', async status => {
    mocks.invoiceFind.mockResolvedValue({ ...invoice(), status });
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(InvoiceSettlementConflictError);
    expect(mocks.invoiceUpdate).not.toHaveBeenCalled(); expect(mocks.subUpdate).not.toHaveBeenCalled();
  });
  it("rejects a cross-tenant/missing invoice", async () => {
    mocks.invoiceFind.mockResolvedValue(null);
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(ManualSubscriptionNotFoundError);
    expect(mocks.subUpdate).not.toHaveBeenCalled();
  });
  it.each([{ amountPaid: 3499 }, { currency: "USD" }, { planId: "BAND_11_25" }, { billingInterval: "YEARLY" }])("rejects changed invoice terms %o", async change => {
    if ("amountPaid" in change) await expect(activateManualSubscription("h", admin, { ...input, amountPaid: change.amountPaid! }, now)).rejects.toBeInstanceOf(ManualSubscriptionIntegrityError);
    else { mocks.invoiceFind.mockResolvedValue({ ...invoice(), ...change }); await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(ManualSubscriptionIntegrityError); }
    expect(mocks.subUpdate).not.toHaveBeenCalled();
  });
  it.each([new Date("2026-03-20Z"), new Date("2026-04-02Z")])("rejects invoice gaps or overlap for changed current end %s", async end => {
    mocks.subFind.mockResolvedValue({ ...subscription(), currentPeriodEndsAt: end });
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(ManualSubscriptionIntegrityError);
    expect(mocks.subUpdate).not.toHaveBeenCalled();
  });
  it("rejects a paid-period overlap even when the previous period has already expired", async () => {
    mocks.subFind.mockResolvedValue({ ...subscription(), currentPeriodEndsAt: new Date("2026-02-15Z") });
    mocks.invoiceFind.mockResolvedValue({ ...invoice(), periodStartsAt: new Date("2026-02-01Z"), periodEndsAt: new Date("2026-04-01Z") });
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(ManualSubscriptionIntegrityError);
    expect(mocks.subUpdate).not.toHaveBeenCalled(); expect(mocks.invoiceUpdate).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("permits a non-overlapping invoice period that starts after expired coverage", async () => {
    mocks.subFind.mockResolvedValue({ ...subscription(), currentPeriodEndsAt: new Date("2026-02-15Z") });
    mocks.invoiceFind.mockResolvedValue({ ...invoice(), periodStartsAt: new Date("2026-02-20Z"), periodEndsAt: new Date("2026-04-01Z") });
    await activateManualSubscription("h", admin, input, now);
    expect(mocks.subUpdate).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({currentPeriodStartsAt:new Date("2026-02-20Z"),currentPeriodEndsAt:new Date("2026-04-01Z")})}));
  });
  it.each([{ isActive: false, platformRole: "PLATFORM_BILLING" }, { isActive: true, platformRole: "PLATFORM_SUPPORT" }, { isActive: true, platformRole: null }])("rejects an inactive or changed actor %o", async actor => {
    mocks.query.mockImplementation(async (parts: TemplateStringsArray) => parts.join("").includes('FROM "User"') ? [actor] : []);
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(ManualActivationForbiddenError);
    expect(mocks.subUpdate).not.toHaveBeenCalled(); expect(mocks.invoiceUpdate).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });
  it("rejects a missing actor", async () => {
    mocks.query.mockResolvedValue([]);
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(ManualActivationForbiddenError);
    expect(mocks.subUpdate).not.toHaveBeenCalled();
  });
  it("rejects reused references before updating anything", async () => {
    mocks.query.mockImplementation(async (parts: TemplateStringsArray) => parts.join("").includes('FROM "User"') ? [{ isActive: true, platformRole: "PLATFORM_BILLING" }] : parts.join("").includes("SELECT EXISTS") ? [{ duplicate: true }] : []);
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toBeInstanceOf(ManualPaymentConflictError);
    expect(mocks.subUpdate).not.toHaveBeenCalled();
  });
  it("propagates audit and queue failures for transaction rollback", async () => {
    mocks.audit.mockRejectedValueOnce(new Error("audit unavailable"));
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toThrow("audit unavailable");
    mocks.audit.mockResolvedValueOnce({}); mocks.queue.mockRejectedValueOnce(new Error("queue unavailable"));
    await expect(activateManualSubscription("h", admin, input, now)).rejects.toThrow("queue unavailable");
  });
});
