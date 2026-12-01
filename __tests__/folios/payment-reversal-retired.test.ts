import { describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: db.transaction } }));
import { POST } from "@/app/api/payments/[id]/reverse/route";

describe("retired payment reversal endpoint", () => {
  it("returns gone without creating or modifying a payment", async () => {
    const response = await POST(new Request("https://hotel.test/api/payments/p/reverse", { method: "POST" }), { params: Promise.resolve({ id: "p" }) });
    expect(response.status).toBe(410);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(db.transaction).not.toHaveBeenCalled();
  });
});
