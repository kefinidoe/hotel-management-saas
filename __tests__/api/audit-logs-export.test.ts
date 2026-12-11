import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const mocks = vi.hoisted(() => ({
  getTenantFromRoute: vi.fn(),
  requireRole: vi.fn(),
  requireAuth: vi.fn(),
  limitAuthRequest: vi.fn(),
  auditFindMany: vi.fn(),
  auditCreate: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdateMany: vi.fn(),
  membershipFindMany: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: mocks.getTenantFromRoute,
  requireRole: mocks.requireRole,
  requireAuth: mocks.requireAuth,
  ROLE_GROUPS: {
    STAFF_ADMIN: ["HOTEL_OWNER", "HOTEL_ADMIN"],
  },
}));

vi.mock("@/lib/auth-rate-limit", () => ({
  limitAuthRequest: mocks.limitAuthRequest,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    auditLog: {
      findMany: mocks.auditFindMany,
      create: mocks.auditCreate,
    },
    user: {
      findUnique: mocks.userFindUnique,
      updateMany: mocks.userUpdateMany,
    },
    hotelMembership: {
      findMany: mocks.membershipFindMany,
    },
  },
}));

describe("audit trail filtering, pagination, CSV export, and password-change auditing", () => {
  beforeEach(() => {
    mocks.getTenantFromRoute.mockResolvedValue({
      hotelId: "hotel-1",
      userId: "user-admin",
      role: "HOTEL_OWNER",
    });
    mocks.requireRole.mockReturnValue(null);
    mocks.requireAuth.mockResolvedValue({
      user: { id: "user-1", email: "staff@hotel.test" },
    });
    mocks.limitAuthRequest.mockResolvedValue(null);
    mocks.auditFindMany.mockReset();
    mocks.auditCreate.mockReset().mockResolvedValue({ id: "audit-created" });
    mocks.userFindUnique.mockReset();
    mocks.userUpdateMany.mockReset();
    mocks.membershipFindMany.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("neutralizes spreadsheet formula injection in CSV cells", async () => {
    const { csvCell, buildAuditTrailCsv } = await import("@/lib/audit-export");
    expect(csvCell("=CMD('calc')")).toBe(`"'=CMD('calc')"`);
    expect(csvCell("+1+1")).toBe(`"'+1+1"`);
    expect(csvCell("-2+3")).toBe(`"'-2+3"`);
    expect(csvCell("@SUM(A1:A2)")).toBe(`"'@SUM(A1:A2)"`);
    expect(csvCell(1500)).toBe("1500");

    const csv = buildAuditTrailCsv([
      {
        createdAt: "2026-12-11T09:00:00.000Z",
        action: "PAYMENT_RECORDED",
        actorName: "=HYPERLINK(\"http://evil\",\"Click\")",
        actorEmail: "staff@hotel.test",
        entity: "Payment",
        entityId: "pay-1",
        ipAddress: "198.51.100.4",
        metadata: { amount: 2500, reference: "+REF1" },
      },
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""Click"")"`);
    expect(csv).toContain("198.51.100.4");
  });

  it("supports search query, date range, cursor pagination, and rejects invalid dates", async () => {
    const { GET } = await import("@/app/api/audit-logs/route");

    const invalidDate = await GET(
      new Request("http://localhost/api/audit-logs?from=2026-02-31")
    );
    expect(invalidDate.status).toBe(400);

    const reversedRange = await GET(
      new Request("http://localhost/api/audit-logs?from=2026-12-12&to=2026-12-01")
    );
    expect(reversedRange.status).toBe(400);

    mocks.auditFindMany
      .mockResolvedValueOnce([
        {
          id: "a1",
          action: "PASSWORD_CHANGED",
          entity: "User",
          entityId: "user-1",
          metadata: { method: "SELF_SERVICE" },
          ipAddress: "203.0.113.9",
          createdAt: "2026-12-11T08:00:00.000Z",
          user: { name: "Grace Owner", email: "grace@hotel.test" },
        },
        {
          id: "a2",
          action: "PAYMENT_RECORDED",
          entity: "Payment",
          entityId: "pay-2",
          metadata: { amount: 4000 },
          ipAddress: null,
          createdAt: "2026-12-11T07:00:00.000Z",
          user: { name: "Grace Owner", email: "grace@hotel.test" },
        },
      ])
      .mockResolvedValueOnce([{ action: "PASSWORD_CHANGED" }, { action: "PAYMENT_RECORDED" }]);

    const res = await GET(
      new Request(
        "http://localhost/api/audit-logs?q=grace&from=2026-12-01&to=2026-12-11&limit=1"
      )
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.hasMore).toBe(true);
    expect(body.nextCursor).toBe("a1");
    expect(body.logs).toHaveLength(1);
    expect(body.logs[0]).toMatchObject({
      id: "a1",
      action: "PASSWORD_CHANGED",
      ipAddress: "203.0.113.9",
    });
    expect(mocks.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 2,
        where: expect.objectContaining({
          hotelId: "hotel-1",
          OR: expect.any(Array),
          createdAt: {
            gte: new Date("2026-12-01T00:00:00.000Z"),
            lte: new Date("2026-12-11T23:59:59.999Z"),
          },
        }),
      })
    );
  });

  it("exports filtered CSV and records an AUDIT_TRAIL_EXPORTED event", async () => {
    const { GET } = await import("@/app/api/audit-logs/route");

    mocks.auditFindMany.mockResolvedValueOnce([
      {
        id: "a1",
        action: "PASSWORD_RESET_COMPLETED",
        entity: "User",
        entityId: "user-1",
        metadata: { method: "EMAIL_TOKEN" },
        ipAddress: "203.0.113.2",
        createdAt: "2026-12-11T08:00:00.000Z",
        user: { name: "Reception Desk", email: "desk@hotel.test" },
      },
    ]);

    const res = await GET(
      new Request("http://localhost/api/audit-logs?format=csv&action=PASSWORD_RESET_COMPLETED")
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("audit-trail-");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const csvText = await res.text();
    expect(csvText).toContain("Password reset completed");
    expect(csvText).toContain("203.0.113.2");
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        hotelId: "hotel-1",
        userId: "user-admin",
        action: "AUDIT_TRAIL_EXPORTED",
      }),
    });
  });

  it("logs PASSWORD_CHANGED audit entries for active memberships when changing own password", async () => {
    const { POST } = await import("@/app/api/profile/password/route");
    const currentHash = await bcrypt.hash("OldSecret123!", 4);
    mocks.userFindUnique.mockResolvedValueOnce({
      id: "user-1",
      isActive: true,
      passwordHash: currentHash,
    });
    mocks.userUpdateMany.mockResolvedValueOnce({ count: 1 });
    mocks.membershipFindMany.mockResolvedValueOnce([{ hotelId: "hotel-1" }]);

    const res = await POST(
      new Request("http://localhost/api/profile/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          currentPassword: "OldSecret123!",
          newPassword: "NewStrongPassword456!",
        }),
      })
    );
    expect(res.status).toBe(200);
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        hotelId: "hotel-1",
        userId: "user-1",
        action: "PASSWORD_CHANGED",
        entity: "User",
        entityId: "user-1",
      }),
    });
  });
});
