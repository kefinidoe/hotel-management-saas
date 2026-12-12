import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  limitAuthRequest: vi.fn(),
  findUnique: vi.fn(),
  updateMany: vi.fn(),
  recordAudit: vi.fn(),
  getClientIp: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({
  requireAuth: mocks.requireAuth,
}));

vi.mock("@/lib/auth-rate-limit", () => ({
  limitAuthRequest: mocks.limitAuthRequest,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: mocks.findUnique,
      updateMany: mocks.updateMany,
    },
  },
}));

vi.mock("@/lib/audit", () => ({
  recordAudit: mocks.recordAudit,
}));

vi.mock("@/lib/client-ip", () => ({
  getClientIp: mocks.getClientIp,
  UNKNOWN_CLIENT_IP: "unknown",
}));

import { GET, PATCH } from "@/app/api/profile/route";
import { AUDIT_ACTION_LABELS, summariseAuditMetadata } from "@/lib/audit-export";

const createdAt = new Date("2026-10-01T08:00:00.000Z");
const lastLoginAt = new Date("2026-12-12T04:30:00.000Z");

const baseUser = {
  id: "user-1",
  name: "Jane Owner",
  email: "jane@hotel.test",
  phone: "+254 700 111 222",
  isActive: true,
  platformRole: null,
  lastLoginAt,
  createdAt,
  memberships: [
    {
      id: "mem-1",
      role: "HOTEL_OWNER",
      department: "Executive",
      status: "ACTIVE",
      hotel: {
        id: "hotel-a",
        name: "Savannah Grand",
        slug: "savannah-grand",
        currency: "KES",
      },
    },
  ],
};

describe("Self-service user profile API (/api/profile)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireAuth.mockResolvedValue({ user: { id: "user-1" } });
    mocks.limitAuthRequest.mockResolvedValue(null);
    mocks.findUnique.mockResolvedValue(baseUser);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.recordAudit.mockResolvedValue(undefined);
    mocks.getClientIp.mockReturnValue("203.0.113.42");
  });

  it("rejects unauthenticated GET and invalid query params", async () => {
    mocks.requireAuth.mockResolvedValueOnce(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    );
    const unauth = await GET(new Request("https://hotel.test/api/profile"));
    expect(unauth.status).toBe(401);

    const badQuery = await GET(new Request("https://hotel.test/api/profile?extra=1"));
    expect(badQuery.status).toBe(400);
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("returns profile with active memberships and cache-control no-store", async () => {
    const res = await GET(new Request("https://hotel.test/api/profile"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");

    const data = await res.json();
    expect(data).toEqual({
      id: "user-1",
      name: "Jane Owner",
      email: "jane@hotel.test",
      phone: "+254 700 111 222",
      platformRole: null,
      lastLoginAt: "2026-12-12T04:30:00.000Z",
      createdAt: "2026-10-01T08:00:00.000Z",
      memberships: baseUser.memberships,
    });
    expect(data.passwordHash).toBeUndefined();
  });

  it("blocks deactivated accounts on GET and PATCH", async () => {
    mocks.findUnique.mockResolvedValueOnce({ ...baseUser, isActive: false });
    const getRes = await GET(new Request("https://hotel.test/api/profile"));
    expect(getRes.status).toBe(403);

    mocks.findUnique.mockResolvedValueOnce({ ...baseUser, isActive: false });
    const patchRes = await PATCH(
      new Request("https://hotel.test/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ name: "Updated Name" }),
      })
    );
    expect(patchRes.status).toBe(403);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("enforces rate limiting and strict input validation on PATCH", async () => {
    mocks.limitAuthRequest.mockResolvedValueOnce(
      NextResponse.json({ error: "Too many requests" }, { status: 429 })
    );
    const limited = await PATCH(
      new Request("https://hotel.test/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ name: "Valid Name" }),
      })
    );
    expect(limited.status).toBe(429);
    expect(mocks.updateMany).not.toHaveBeenCalled();

    const invalidPayloads = [
      "{",
      JSON.stringify({}),
      JSON.stringify({ name: "A" }),
      JSON.stringify({ name: "Jane Owner", email: "hijack@evil.test" }),
      JSON.stringify({ name: "Jane Owner", platformRole: "PLATFORM_SUPER_ADMIN" }),
    ];

    for (const payload of invalidPayloads) {
      const res = await PATCH(
        new Request("https://hotel.test/api/profile", {
          method: "PATCH",
          body: payload,
        })
      );
      expect(res.status).toBe(400);
    }
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("updates name and normalizes empty phone to null, recording PROFILE_UPDATED audit logs", async () => {
    const updatedUser = {
      ...baseUser,
      name: "Jane Mwangi",
      phone: null,
    };
    mocks.findUnique.mockResolvedValueOnce(baseUser).mockResolvedValueOnce(updatedUser);

    const res = await PATCH(
      new Request("https://hotel.test/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ name: "  Jane Mwangi  ", phone: "   " }),
      })
    );
    expect(res.status).toBe(200);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "user-1", isActive: true },
      data: { name: "Jane Mwangi", phone: null },
    });
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-a",
        userId: "user-1",
        action: "PROFILE_UPDATED",
        entity: "User",
        entityId: "user-1",
        metadata: { changedFields: ["name", "phone"] },
        ipAddress: "203.0.113.42",
      }),
      expect.anything()
    );
    const body = await res.json();
    expect(body.name).toBe("Jane Mwangi");
    expect(body.phone).toBeNull();
  });

  it("skips update and audit writes when no fields actually change", async () => {
    const res = await PATCH(
      new Request("https://hotel.test/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ name: "Jane Owner", phone: "+254 700 111 222" }),
      })
    );
    expect(res.status).toBe(200);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it("formats PROFILE_UPDATED labels and changedFields summaries cleanly", () => {
    expect(AUDIT_ACTION_LABELS.PROFILE_UPDATED).toBe("Profile updated");
    expect(summariseAuditMetadata({ changedFields: ["name", "phone"] })).toBe(
      "updated name, phone"
    );
  });
});
