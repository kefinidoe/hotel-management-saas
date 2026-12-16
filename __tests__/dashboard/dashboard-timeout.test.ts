import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  getDashboardLiveOccupancy,
  getDashboardRevenueAnalytics,
} from "@/lib/dashboard-analytics";

function makeAnalyticsDbMock(transactionImpl: PrismaClient["$transaction"]) {
  return {
    $transaction: transactionImpl,
    $queryRaw: vi.fn(),
    payment: { findMany: vi.fn() },
    folioItem: { findMany: vi.fn() },
    room: { findMany: vi.fn() },
  } as unknown as PrismaClient;
}

describe("dashboard analytics transaction wait limits and timeout resilience", () => {
  it("passes explicit maxWait and timeout for revenue analytics and degrades cleanly on P2028", async () => {
    const p2028 = Object.assign(
      new Error("Transaction API error: Unable to start a transaction in the given time."),
      { code: "P2028" }
    );
    const transaction = vi.fn().mockRejectedValueOnce(p2028);
    const db = makeAnalyticsDbMock(transaction as unknown as PrismaClient["$transaction"]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const result = await getDashboardRevenueAnalytics(
        db,
        "hotel-a",
        "Africa/Nairobi",
        new Date("2026-12-09T18:00:00Z")
      );

      expect(transaction).toHaveBeenCalledOnce();
      expect(transaction.mock.calls[0][1]).toEqual({
        isolationLevel: "RepeatableRead",
        maxWait: 10_000,
        timeout: 30_000,
      });
      expect(result).toMatchObject({ status: "unavailable" });
      expect(typeof (result as { timeZoneLabel?: unknown })?.timeZoneLabel).toBe("string");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("passes explicit maxWait and timeout for live occupancy and degrades cleanly on P2028", async () => {
    const p2028 = Object.assign(
      new Error("Transaction API error: Unable to start a transaction in the given time."),
      { code: "P2028" }
    );
    const transaction = vi.fn().mockRejectedValueOnce(p2028);
    const db = makeAnalyticsDbMock(transaction as unknown as PrismaClient["$transaction"]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const result = await getDashboardLiveOccupancy(db, "hotel-a", true);

      expect(transaction).toHaveBeenCalledOnce();
      expect(transaction.mock.calls[0][1]).toEqual({
        isolationLevel: "RepeatableRead",
        maxWait: 10_000,
        timeout: 30_000,
      });
      expect(result).toBeNull();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
