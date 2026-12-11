import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  getTenantFromRoute: vi.fn(),
  requireRole: vi.fn(),
  findGuests: vi.fn(),
  findGuest: vi.fn(),
  updateGuest: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock("next/server", () => {
  class MockNextResponse extends Response {
    static json(body: unknown, init?: ResponseInit) {
      return new MockNextResponse(JSON.stringify(body), {
        ...init,
        headers: { "Content-Type": "application/json", ...init?.headers },
      });
    }
  }
  return { NextResponse: MockNextResponse };
});

vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: mocks.getTenantFromRoute,
  requireRole: mocks.requireRole,
  requireModule: async () => null,
  ROLE_GROUPS: { GUEST_STAYS: ["HOTEL_OWNER", "RECEPTIONIST"] },
}));

vi.mock("@/lib/audit", () => ({
  recordAudit: mocks.recordAudit,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    guest: {
      findMany: mocks.findGuests,
      findUnique: mocks.findGuest,
      update: mocks.updateGuest,
    },
    $transaction: async (callback: (tx: unknown) => unknown) =>
      callback({
        guest: {
          findUnique: mocks.findGuest,
          update: mocks.updateGuest,
        },
      }),
  },
}));

import { GET as listGuests } from "@/app/api/guests/route";
import { PUT as updateGuestProfile } from "@/app/api/guests/[id]/route";

describe("guest profile updates & CSV directory export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTenantFromRoute.mockResolvedValue({
      hotelId: "hotel-a",
      userId: "user-a",
      role: "RECEPTIONIST",
    });
    mocks.requireRole.mockReturnValue(null);
    mocks.recordAudit.mockResolvedValue(true);
  });

  it("validates guest profile fields and enforces tenant-scoped updates with audit logging", async () => {
    const existing = {
      id: "guest-1",
      hotelId: "hotel-a",
      fullName: "Amina Njeri",
      phone: "+254700000001",
      email: "amina@example.test",
      idNumber: null,
      nationality: "Kenyan",
      vehicleRegistration: null,
      notes: null,
      isArchived: false,
    };

    // Rejects invalid email before touching DB
    const badEmail = await updateGuestProfile(
      new Request("https://hotel.test/api/guests/guest-1", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fullName: "Amina Njeri", email: "not-an-email" }),
      }),
      { params: Promise.resolve({ id: "guest-1" }) }
    );
    expect(badEmail.status).toBe(400);
    expect(mocks.findGuest).not.toHaveBeenCalled();

    // Returns 404 when guest does not belong to active hotel
    mocks.findGuest.mockResolvedValueOnce(null);
    const missing = await updateGuestProfile(
      new Request("https://hotel.test/api/guests/foreign", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fullName: "Foreign Guest" }),
      }),
      { params: Promise.resolve({ id: "foreign" }) }
    );
    expect(missing.status).toBe(404);

    // Skips DB write and audit when values are unchanged
    mocks.findGuest.mockResolvedValueOnce(existing);
    const noop = await updateGuestProfile(
      new Request("https://hotel.test/api/guests/guest-1", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Amina Njeri",
          phone: "+254700000001",
          email: "amina@example.test",
          nationality: "Kenyan",
        }),
      }),
      { params: Promise.resolve({ id: "guest-1" }) }
    );
    expect(noop.status).toBe(200);
    expect(mocks.updateGuest).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();

    // Updates changed fields and records strict GUEST_UPDATED audit entry
    mocks.findGuest.mockResolvedValueOnce(existing);
    const updatedRow = {
      id: "guest-1",
      fullName: "Amina W. Njeri",
      phone: "+254711111111",
      email: "amina@example.test",
      idNumber: "ID-998877",
      nationality: "Kenyan",
      vehicleRegistration: "KDA 123A",
      notes: "Quiet room preferred",
      isArchived: false,
    };
    mocks.updateGuest.mockResolvedValueOnce(updatedRow);

    const okRes = await updateGuestProfile(
      new Request("https://hotel.test/api/guests/guest-1", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: "Amina W. Njeri",
          phone: "+254711111111",
          email: "amina@example.test",
          idNumber: "ID-998877",
          nationality: "Kenyan",
          vehicleRegistration: "KDA 123A",
          notes: "Quiet room preferred",
        }),
      }),
      { params: Promise.resolve({ id: "guest-1" }) }
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual(updatedRow);
    expect(mocks.updateGuest).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id_hotelId: { id: "guest-1", hotelId: "hotel-a" } },
      })
    );
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-a",
        userId: "user-a",
        action: "GUEST_UPDATED",
        entity: "Guest",
        entityId: "guest-1",
      }),
      expect.anything(),
      { strict: true }
    );
  });

  it("exports formula-safe CSV guest directory and records audit event", async () => {
    mocks.findGuests.mockResolvedValueOnce([
      {
        id: "g1",
        fullName: "=HYPERLINK(\"http://evil\",\"VIP\")",
        phone: "+254700000001",
        email: "vip@hotel.test",
        idNumber: "P12345",
        nationality: "Kenyan",
        vehicleRegistration: "KAA 001A",
        notes: "@alert note",
        isArchived: false,
        reservations: [
          {
            status: "CHECKED_IN",
            rooms: [{ room: { number: "101" } }],
          },
        ],
      },
    ]);

    const res = await listGuests(new Request("https://hotel.test/api/guests?format=csv"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const csv = await res.text();
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""VIP"")"`);
    expect(csv).toContain(`"'+254700000001"`);
    expect(csv).toContain(`"'@alert note"`);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel-a",
        userId: "user-a",
        action: "GUEST_DIRECTORY_EXPORTED",
      }),
      expect.anything()
    );
  });
});
