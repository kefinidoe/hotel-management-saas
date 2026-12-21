// Disposable-only verification. Never use with application or customer data.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

async function main() {
  const expected = "postgresql://postgres:disposable_test_only@127.0.0.1:55440/hms_renewal_disposable";
  if (process.env.DATABASE_URL !== expected || process.env.DIRECT_URL !== expected ||
      process.env.SAAS_ENVIRONMENT !== "saas" || process.env.SAAS_DATABASE_IDENTIFIER !== "hms_renewal_disposable") {
    throw new Error("Refusing to run: this test requires the exact disposable loopback target.");
  }
  process.env.SUBSCRIPTION_NOTIFICATION_OUTBOX_ENABLED = "true";
  process.env.SUBSCRIPTION_EMAIL_ENABLED = "false";
  const { prisma } = await import("../lib/prisma");
  const { activateManualSubscription } = await import("../lib/activate-manual-subscription");
  const { evaluateSubscriptionStatus } = await import("../lib/entitlements");
  const { subscriptionSchedulerTick } = await import("../lib/subscription-email/scheduler");
  // @ts-expect-error pg has no bundled declarations in this repository.
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: expected });
  try {
    const identity = await pool.query("SELECT current_database() AS name, inet_server_port() AS port");
    assert.deepEqual(identity.rows[0], { name: "hms_renewal_disposable", port: 5432 });
    const token = randomUUID().replace(/-/g, "");
    const now = new Date();
    const expired = new Date(now.getTime() - 10 * 86400000);
    const hotel = await prisma.hotel.create({ data: { name: "Fictional Renewal Test", slug: `renewal-${token}`, status: "ACTIVE" } });
    const admin = await prisma.user.create({ data: { name: "Fictional Admin", email: `admin-${token}@example.invalid`, passwordHash: "not-a-real-password", platformRole: "PLATFORM_SUPER_ADMIN" } });
    const owner = await prisma.user.create({ data: { name: "Fictional Owner", email: `owner-${token}@example.invalid`, passwordHash: "not-a-real-password" } });
    await prisma.hotelMembership.create({ data: { userId: owner.id, hotelId: hotel.id, role: "HOTEL_OWNER", status: "ACTIVE" } });
    const subscription = await prisma.subscription.create({ data: { hotelId: hotel.id, planId: "BAND_1_10", status: "ACTIVE", currentPeriodStartsAt: new Date(expired.getTime() - 30 * 86400000), currentPeriodEndsAt: expired, currency: "KES" } });
    assert.equal(evaluateSubscriptionStatus({ status: subscription.status, hotelStatus: hotel.status, currentPeriodEndsAt: expired }, now).isOperational, false);
    const result = await activateManualSubscription(hotel.id, { userId: admin.id, platformRole: "PLATFORM_SUPER_ADMIN" }, { action: "ACTIVATE_MANUAL_PAYMENT", paymentVerified: true, referenceCode: `TEST${token.toUpperCase()}`, amountPaid: 3500, durationDays: 30, reason: "Fictional isolated test" }, now);
    const updated = await prisma.subscription.findUniqueOrThrow({ where: { hotelId: hotel.id } });
    const invoice = await prisma.subscriptionInvoice.findUniqueOrThrow({ where: { id: result.invoiceId } });
    const audit = await prisma.auditLog.findFirst({ where: { hotelId: hotel.id, action: "PLATFORM_MANUAL_PAYMENT_ACTIVATED" } });
    const outbox = await prisma.subscriptionNotificationOutbox.findFirstOrThrow({ where: { hotelId: hotel.id, eventType: "PAYMENT_CONFIRMED" } });
    assert.equal(updated.status, "ACTIVE");
    assert.equal(evaluateSubscriptionStatus({ status: updated.status, hotelStatus: "ACTIVE", currentPeriodEndsAt: updated.currentPeriodEndsAt }, now).isOperational, true);
    assert.equal(invoice.status, "PAID"); assert.ok(audit); assert.equal(outbox.state, "PENDING");
    const messages: Array<{ recipient: string; subject: string }> = [];
    const send = async (message: { recipient: string; subject: string }) => { messages.push(message); return { status: "accepted" as const, providerId: "fictional-provider" }; };
    const db = { query: (sql: string, params?: unknown[]) => pool.query(sql, params) };
    const first = await subscriptionSchedulerTick(db as never, { now, deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
    assert.equal(first.results.filter((x) => x === "accepted").length, 1);
    assert.equal(messages.length, 1); assert.equal(messages[0].recipient, owner.email); assert.equal(messages[0].subject, "Imarisha Lodge System payment recorded");
    const again = await subscriptionSchedulerTick(db as never, { now, deliveryEnabled: true, adminEmail: "admin@example.invalid", send });
    assert.equal(again.results.filter((x) => x === "accepted").length, 0); assert.equal(messages.length, 1);
    console.log("PASS: expired access restricted; actual activation restored access, created invoice, audit and outbox; scheduler delivered once to a mocked provider.");
    console.log("No real email was sent. Payment and all records were fictional and isolated.");
  } finally { await pool.end(); await prisma.$disconnect(); }
}
main().catch((error) => { console.error("Isolated renewal verification failed:", error); process.exitCode = 1; });
