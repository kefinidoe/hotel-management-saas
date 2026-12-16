import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const mocks = vi.hoisted(() => ({
  limitAuthRequest: vi.fn(),
  recordAudit: vi.fn(),
  findFirstUser: vi.fn(),
  findUniqueUser: vi.fn(),
  updateManyUser: vi.fn(),
  fetchMock: vi.fn(),
}));

vi.mock("@/lib/auth-rate-limit", () => ({
  AUTH_RATE_LIMITS: {
    login: { account: 5, ip: 100, seconds: 900 },
    registration: { account: 5, ip: 100, seconds: 3600 },
    password: { account: 5, ip: 100, seconds: 900 },
    invitation: { account: 10, ip: 200, seconds: 900 },
    invitationCreate: { account: 10, actor: 30, ip: 200, seconds: 900 },
    passwordResetRequest: { account: 3, ip: 30, seconds: 900 },
    passwordResetConfirm: { account: 5, ip: 50, seconds: 900 },
  },
  limitAuthRequest: mocks.limitAuthRequest,
}));

vi.mock("@/lib/audit", () => ({
  recordAudit: mocks.recordAudit,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: mocks.findFirstUser,
      findUnique: mocks.findUniqueUser,
      updateMany: mocks.updateManyUser,
    },
  },
}));

describe("password reset tokens and auth recovery routes", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret-for-password-reset-32chars");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    vi.stubEnv("DATABASE_URL", "postgresql://user:pass@localhost:5432/test");
    vi.stubEnv("RESEND_API_KEY", "re_test_key_placeholder");
    vi.stubEnv("AUTH_EMAIL_FROM", "Imarisha Lodge <no-reply@example.test>");

    mocks.limitAuthRequest.mockReset().mockResolvedValue(null);
    mocks.recordAudit.mockReset().mockResolvedValue(true);
    mocks.findFirstUser.mockReset();
    mocks.findUniqueUser.mockReset();
    mocks.updateManyUser.mockReset();
    mocks.fetchMock.mockReset().mockResolvedValue(
      new Response(JSON.stringify({ id: "email_1" }), { status: 200 })
    );
    vi.stubGlobal("fetch", mocks.fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("creates, verifies, expires, and invalidates HMAC tokens bound to passwordHash", async () => {
    const {
      createPasswordResetToken,
      parsePasswordResetToken,
      matchesPasswordFingerprint,
      PASSWORD_RESET_TTL_SECONDS,
    } = await import("@/lib/password-reset");

    const now = 1_700_000_000_000;
    const hashA = await bcrypt.hash("InitialPass123!", 4);
    const hashB = await bcrypt.hash("RotatedPass456!", 4);

    const token = createPasswordResetToken({
      userId: "user_1",
      passwordHash: hashA,
      nowMs: now,
    })!;
    expect(token).toBeTruthy();

    const parsed = parsePasswordResetToken(token, now + 60_000);
    expect(parsed).not.toBeNull();
    expect(parsed?.userId).toBe("user_1");
    expect(matchesPasswordFingerprint(hashA, parsed!.fingerprint)).toBe(true);
    expect(matchesPasswordFingerprint(hashB, parsed!.fingerprint)).toBe(false);

    // Tampered token fails
    const tampered = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
    expect(parsePasswordResetToken(tampered, now + 60_000)).toBeNull();

    // Expired token fails
    expect(
      parsePasswordResetToken(token, now + (PASSWORD_RESET_TTL_SECONDS + 5) * 1000)
    ).toBeNull();
  });

  it("rejects cross-origin and offline forgot-password requests cleanly", async () => {
    const { POST } = await import("@/app/api/auth/forgot-password/route");

    const crossSite = await POST(
      new Request("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "owner@hotel.test" }),
      })
    );
    expect(crossSite.status).toBe(403);

    vi.stubEnv("DATABASE_URL", "");
    const offline = await POST(
      new Request("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "owner@hotel.test" }),
      })
    );
    expect(offline.status).toBe(503);
    expect(await offline.json()).toMatchObject({ error: "DATABASE_UNAVAILABLE" });
  });

  it("returns 503 when email transport is unconfigured without enumerating accounts", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const { POST } = await import("@/app/api/auth/forgot-password/route");

    const res = await POST(
      new Request("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "owner@hotel.test" }),
      })
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: "EMAIL_DELIVERY_UNAVAILABLE" });
    expect(mocks.findFirstUser).not.toHaveBeenCalled();

    vi.stubEnv("RESEND_API_KEY", "re_test_123456");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXTAUTH_URL", "");
    const missingUrlRes = await POST(
      new Request("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "owner@hotel.test" }),
      })
    );
    expect(missingUrlRes.status).toBe(503);
    expect(await missingUrlRes.json()).toMatchObject({ error: "EMAIL_DELIVERY_UNAVAILABLE" });
    expect(mocks.findFirstUser).not.toHaveBeenCalled();
  });

  it("returns identical neutral responses for known and unknown emails and dispatches email only for active accounts", async () => {
    const { POST } = await import("@/app/api/auth/forgot-password/route");

    mocks.findFirstUser.mockResolvedValueOnce(null);
    const unknownRes = await POST(
      new Request("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "nobody@hotel.test" }),
      })
    );
    expect(unknownRes.status).toBe(200);
    const unknownBody = await unknownRes.json();
    expect(mocks.fetchMock).not.toHaveBeenCalled();

    const hash = await bcrypt.hash("CurrentSecret123!", 4);
    mocks.findFirstUser.mockResolvedValueOnce({
      id: "user_active",
      name: "Grace Owner",
      email: "grace@hotel.test",
      isActive: true,
      passwordHash: hash,
    });
    const knownRes = await POST(
      new Request("http://localhost:3000/api/auth/forgot-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ email: "grace@hotel.test" }),
      })
    );
    expect(knownRes.status).toBe(200);
    expect(await knownRes.json()).toEqual(unknownBody);
    expect(mocks.fetchMock).toHaveBeenCalledTimes(1);
    const [endpoint, reqInit] = mocks.fetchMock.mock.calls[0];
    expect(endpoint).toBe("https://api.resend.com/emails");
    const emailPayload = JSON.parse(String(reqInit.body));
    expect(emailPayload.to).toEqual(["grace@hotel.test"]);
    expect(emailPayload.text).toContain("http://localhost:3000/reset-password?token=");
  });

  it("resets password once, prevents reuse/replay, and records audit logs", async () => {
    const { createPasswordResetToken } = await import("@/lib/password-reset");
    const { GET, POST } = await import("@/app/api/auth/reset-password/route");

    const oldHash = await bcrypt.hash("OldPassword123!", 4);
    const token = createPasswordResetToken({
      userId: "user_1",
      passwordHash: oldHash,
    })!;

    mocks.findUniqueUser.mockResolvedValueOnce({
      id: "user_1",
      isActive: true,
      passwordHash: oldHash,
    });
    const verifyRes = await GET(
      new Request(`http://localhost:3000/api/auth/reset-password?token=${encodeURIComponent(token)}`)
    );
    expect(verifyRes.status).toBe(200);
    expect(await verifyRes.json()).toEqual({ valid: true });

    // Reject reusing current password
    mocks.findUniqueUser.mockResolvedValueOnce({
      id: "user_1",
      isActive: true,
      passwordHash: oldHash,
      memberships: [{ hotelId: "hotel_1" }],
    });
    const reuseRes = await POST(
      new Request("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ token, newPassword: "OldPassword123!" }),
      })
    );
    expect(reuseRes.status).toBe(400);

    // Valid reset succeeds
    mocks.findUniqueUser.mockResolvedValueOnce({
      id: "user_1",
      isActive: true,
      passwordHash: oldHash,
      memberships: [{ hotelId: "hotel_1" }],
    });
    mocks.updateManyUser.mockResolvedValueOnce({ count: 1 });
    const resetRes = await POST(
      new Request("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ token, newPassword: "BrandNewPassword456!" }),
      })
    );
    expect(resetRes.status).toBe(200);
    expect(mocks.updateManyUser).toHaveBeenCalledWith({
      where: { id: "user_1", isActive: true, passwordHash: oldHash },
      data: { passwordHash: expect.any(String) },
    });
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        hotelId: "hotel_1",
        userId: "user_1",
        action: "PASSWORD_RESET_COMPLETED",
      }),
      expect.anything()
    );

    // Replay of same token fails after passwordHash updated
    const newHash = await bcrypt.hash("BrandNewPassword456!", 4);
    mocks.findUniqueUser.mockResolvedValueOnce({
      id: "user_1",
      isActive: true,
      passwordHash: newHash,
      memberships: [{ hotelId: "hotel_1" }],
    });
    const replayRes = await POST(
      new Request("http://localhost:3000/api/auth/reset-password", {
        method: "POST",
        headers: {
          origin: "http://localhost:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ token, newPassword: "AnotherPassword789!" }),
      })
    );
    expect(replayRes.status).toBe(400);
  });
});
