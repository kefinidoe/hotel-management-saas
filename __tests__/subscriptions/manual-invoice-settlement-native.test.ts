import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// This test is run only by the Linux CI job after it creates and positively
// identifies its own disposable PostgreSQL cluster. It never uses ambient URLs.
const enabled = process.env.SAAS_CI_INVOICE_SETTLEMENT === "1";
const state = vi.hoisted(() => ({ db: null as any, failQueue: false, queueGate: null as Promise<void> | null, queueStarted: null as (() => void) | null }));
vi.mock("@/lib/prisma", () => ({ prisma: state.db }));
vi.mock("@/lib/subscription-email/queue-payment", () => ({ queueManualPaymentNotice: async () => { if (state.failQueue) throw new Error("simulated outbox failure"); state.queueStarted?.(); if (state.queueGate) await state.queueGate; } }));
let db: PrismaClient;
let settle: typeof import("@/lib/activate-manual-subscription").activateManualSubscription;
const now = new Date("2027-01-01T00:00:00Z");
const request = (invoiceId: string, referenceCode: string) => ({ action: "ACTIVATE_MANUAL_PAYMENT" as const, paymentVerified: true as const, invoiceId, referenceCode, amountPaid: 3500, durationDays: 30, reason: "Verified fictional payment" });

beforeAll(async () => {
  if (!enabled) return;
  const root = process.env.CI_DISPOSABLE_ROOT;
  const runner = process.env.RUNNER_TEMP;
  if (process.env.CI !== "true" || !root || !runner || !realpathSync(root).startsWith(realpathSync(runner) + path.sep) || readFileSync(path.join(root, "DISPOSABLE"), "utf8").trim() !== "DISPOSABLE_HOTEL_SAAS_ONLY") throw new Error("Disposable CI marker required");
  db = new PrismaClient({ datasources: { db: { url: "postgresql://postgres@127.0.0.1:55434/hotel_saas_disposable_audit" } } });
  const identity = await db.$queryRaw<Array<{ dir: string; name: string }>>`SELECT current_setting('data_directory') AS dir, current_database() AS name`;
  if (identity.length !== 1 || realpathSync(identity[0].dir) !== realpathSync(path.join(root, "pgdata")) || identity[0].name !== "hotel_saas_disposable_audit") throw new Error("Refusing unverified database");
  state.db = db;
  ({ activateManualSubscription: settle } = await import("@/lib/activate-manual-subscription"));
}, 30000);
afterAll(async () => { if (db) await db.$disconnect(); });

async function fixture() {
  const suffix = randomUUID();
  const hotel = await db.hotel.create({ data: { name: "Fictional invoice hotel", slug: `settlement-${suffix}` } });
  const user = await db.user.create({ data: { name: "Fictional administrator", email: `${suffix}@example.invalid`, passwordHash: "not-a-real-password", platformRole: "PLATFORM_BILLING" } });
  const sub = await db.subscription.create({ data: { hotelId: hotel.id, planId: "BAND_1_10", status: "ACTIVE", currency: "KES", billingInterval: "MONTHLY", currentPeriodStartsAt: new Date("2026-12-01Z"), currentPeriodEndsAt: new Date("2027-02-01Z") } });
  const invoice = await db.subscriptionInvoice.create({ data: { hotelId: hotel.id, subscriptionId: sub.id, invoiceNumber: `CI-${suffix}`, status: "ISSUED", planId: sub.planId, planName: "Fictional plan", billingInterval: "MONTHLY", currency: "KES", subtotal: 3500, taxAmount: 0, amount: 3500, amountPaid: 0, periodStartsAt: new Date("2027-02-01Z"), periodEndsAt: new Date("2027-03-01Z") } });
  return { hotel, user, sub, invoice };
}

describe.skipIf(!enabled)("invoice settlement on disposable migrated PostgreSQL", () => {
  it("serializes competing settlements and records just one payment and audit", async () => {
    const { hotel, user, sub, invoice } = await fixture();
    const actor = { userId: user.id, platformRole: "PLATFORM_BILLING" };
    const results = await Promise.allSettled([settle(hotel.id, actor, request(invoice.id, `A-${randomUUID()}`), now), settle(hotel.id, actor, request(invoice.id, `B-${randomUUID()}`), now)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1);
    const stored = await db.subscriptionInvoice.findUniqueOrThrow({ where: { id: invoice.id } });
    const current = await db.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    expect(stored.status).toBe("PAID"); expect(stored.amountPaid.toString()).toBe("3500");
    expect(current.currentPeriodEndsAt).toEqual(new Date("2027-03-01Z"));
    expect(await db.auditLog.count({ where: { hotelId: hotel.id, entity: "Subscription", entityId: sub.id, action: "PLATFORM_MANUAL_PAYMENT_ACTIVATED" } })).toBe(1);
    expect(await db.subscriptionInvoice.count({ where: { hotelId: hotel.id } })).toBe(1);
  }, 30000);
  it("rolls back invoice, subscription, and audit when the transactional outbox fails", async () => {
    const { hotel, user, sub, invoice } = await fixture();
    state.failQueue = true;
    try { await expect(settle(hotel.id, { userId: user.id, platformRole: "PLATFORM_BILLING" }, request(invoice.id, `R-${randomUUID()}`), now)).rejects.toThrow("simulated outbox failure"); }
    finally { state.failQueue = false; }
    expect((await db.subscriptionInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe("ISSUED");
    expect((await db.subscription.findUniqueOrThrow({ where: { id: sub.id } })).currentPeriodEndsAt).toEqual(new Date("2027-02-01Z"));
    expect(await db.auditLog.count({ where: { hotelId: hotel.id, entity: "Subscription", entityId: sub.id } })).toBe(0);
  }, 30000);
  it("refuses an actor whose account was deactivated before settlement", async () => {
    const { hotel, user, sub, invoice } = await fixture();
    await db.user.update({ where: { id: user.id }, data: { isActive: false } });
    await expect(settle(hotel.id, { userId: user.id, platformRole: "PLATFORM_BILLING" }, request(invoice.id, `D-${randomUUID()}`), now)).rejects.toThrow(/permissions changed/);
    expect((await db.subscriptionInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe("ISSUED");
    expect(await db.auditLog.count({ where: { hotelId: hotel.id, entityId: sub.id } })).toBe(0);
  }, 30000);
  it("rejects overlap with expired coverage without changing records", async () => {
    const { hotel, user, sub, invoice } = await fixture();
    await db.subscription.update({where:{id:sub.id},data:{currentPeriodEndsAt:new Date("2026-12-15Z")}});
    await db.subscriptionInvoice.update({where:{id:invoice.id},data:{periodStartsAt:new Date("2026-12-01Z"),periodEndsAt:new Date("2027-02-01Z")}});
    await expect(settle(hotel.id, {userId:user.id,platformRole:"PLATFORM_BILLING"}, request(invoice.id,`O-${randomUUID()}`),now)).rejects.toThrow(/period no longer matches/);
    expect((await db.subscriptionInvoice.findUniqueOrThrow({where:{id:invoice.id}})).status).toBe("ISSUED");
    expect((await db.subscription.findUniqueOrThrow({where:{id:sub.id}})).currentPeriodEndsAt).toEqual(new Date("2026-12-15Z"));
    expect(await db.auditLog.count({where:{hotelId:hotel.id,entityId:sub.id}})).toBe(0);
  }, 30000);
  it("holds the actor row against concurrent role changes until settlement commits", async () => {
    const { hotel, user, invoice } = await fixture();
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    state.queueStarted = entered;
    state.queueGate = new Promise<void>(resolve => { release = resolve; });
    const payment = settle(hotel.id, { userId: user.id, platformRole: "PLATFORM_BILLING" }, request(invoice.id, `L-${randomUUID()}`), now);
    try {
      await started;
      const revoke = db.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout = '300ms'`;
        await tx.user.update({ where: { id: user.id }, data: { isActive: false } });
      });
      await expect(revoke).rejects.toThrow();
    } finally {
      release(); state.queueGate = null; state.queueStarted = null;
      await payment;
    }
    await db.user.update({ where: { id: user.id }, data: { isActive: false } });
    expect((await db.subscriptionInvoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe("PAID");
  }, 30000);

});
