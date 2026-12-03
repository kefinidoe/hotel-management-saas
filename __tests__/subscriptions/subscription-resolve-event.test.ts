import { describe, expect, it } from "vitest";
import { resolveEvent } from "@/proposals/subscription-automation/resolve-event";
import type { ClaimedEvent } from "@/proposals/subscription-automation/outbox-operations";
const end = new Date("2027-01-31T12:00:00Z");
const event: ClaimedEvent = { id: "one", hotelId: "hotel-a", subscriptionId: "sub-a", eventKey: "trial-7", eventType: "TRIAL_REMINDER", recipientKind: "OWNER", periodEnd: end, claimToken: "token" };
const current = { hotelId: "hotel-a", subscriptionId: "sub-a", hotelName: "Example", hotelStatus: "TRIALING", subscriptionStatus: "TRIALING", trialEndsAt: end, currentPeriodEndsAt: end };
const now = new Date("2027-01-24T12:00:00Z");
describe("candidate event revalidation", () => {
  it("generates a reminder only for the same current tenant and period", () => {
    expect(resolveEvent(event, current, "owner@example.invalid", now)?.subject).toContain("reminder");
    expect(resolveEvent(event, { ...current, hotelId: "other" }, "owner@example.invalid", now)).toBeNull();
    expect(resolveEvent(event, { ...current, trialEndsAt: new Date("2027-02-01T12:00:00Z") }, "owner@example.invalid", now)).toBeNull();
    expect(resolveEvent(event, { ...current, subscriptionStatus: "ACTIVE" }, "owner@example.invalid", now)).toBeNull();
    expect(resolveEvent(event, current, null, now)).toBeNull();
    expect(resolveEvent(event, current, "owner@example.invalid", end)).toBeNull();
  });
  it("confirms only an independently recorded paid invoice for the same hotel", () => {
    const paid = { ...event, eventType: "PAYMENT_CONFIRMED", eventKey: "PAYMENT_CONFIRMED/invoice-a" };
    const invoice = { id: "invoice-a", hotelId: "hotel-a", subscriptionId: "sub-a", status: "PAID", paidAt: now };
    expect(resolveEvent(paid, current, "owner@example.invalid", now, invoice)?.subject).toContain("payment recorded");
    expect(resolveEvent(paid, current, "owner@example.invalid", now, { ...invoice, status: "ISSUED" })).toBeNull();
    expect(resolveEvent(paid, current, "owner@example.invalid", now, { ...invoice, hotelId: "other" })).toBeNull();
    expect(resolveEvent(paid, current, "owner@example.invalid", now)).toBeNull();
  });
  it("only generates expiry notices after the expiry instant", () => {
    const expired = { ...event, eventType: "TRIAL_EXPIRED" };
    expect(resolveEvent(expired, current, "owner@example.invalid", now)).toBeNull();
    expect(resolveEvent(expired, current, "owner@example.invalid", end)?.subject).toContain("expired");
  });
});
