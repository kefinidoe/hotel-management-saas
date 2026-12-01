import { afterEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ query: vi.fn(), find: vi.fn(), aggregate: vi.fn(), transaction: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: m.transaction } }));
import { getRestaurantActivity } from "@/lib/restaurant-dashboard";
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });
describe("restaurant activity business day", () => {
  it("uses the tenant's day in both integrity check and sales query", async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-03T22:30:00Z"));
    m.query.mockResolvedValue([{ invalid: false }]); m.find.mockResolvedValue([]); m.aggregate.mockResolvedValue({ _sum: { total: 0 } });
    m.transaction.mockImplementation(async cb => cb({ $queryRaw: m.query, folioItem: { findMany: m.find, aggregate: m.aggregate } }));
    await getRestaurantActivity("hotel", "Africa/Nairobi");
    const expected = { gte: new Date("2026-11-03T21:00:00Z"), lt: new Date("2026-11-04T21:00:00Z") };
    expect(m.aggregate.mock.calls[0][0].where.createdAt).toEqual(expected);
    const dates = m.query.mock.calls[0].slice(1).filter((value: unknown) => value instanceof Date);
    expect(dates).toContainEqual(expected.gte); expect(dates).toContainEqual(expected.lt);
  });
});
