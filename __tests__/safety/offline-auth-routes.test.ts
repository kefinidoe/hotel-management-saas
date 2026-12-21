import { afterEach, describe, expect, it, vi } from "vitest";

const { prismaModuleLoaded, authModuleLoaded, nextAuthHandler } = vi.hoisted(() => ({
  prismaModuleLoaded: vi.fn(),
  authModuleLoaded: vi.fn(),
  nextAuthHandler: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  prismaModuleLoaded();
  return { prisma: {} };
});
vi.mock("@/lib/auth", () => {
  authModuleLoaded();
  return { authOptions: {} };
});
vi.mock("next-auth", () => ({
  __esModule: true,
  default: nextAuthHandler,
  getServerSession: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("database-backed authentication routes in offline preview", () => {
  it("rejects cross-origin registration requests before loading Prisma", async () => {
    vi.stubEnv("ALLOW_PUBLIC_REGISTRATION", "true");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    const { POST } = await import("../../app/api/auth/register/route");
    const response = await POST(new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { origin: "https://evil.example.invalid", "content-type": "application/json" },
      body: JSON.stringify({
        name: "Cross Origin",
        email: "cross@example.invalid",
        password: "NotARealPassword123!",
      }),
    }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "CSRF_ORIGIN_INVALID" });
    expect(prismaModuleLoaded).not.toHaveBeenCalled();
  });

  it("disables public registration by default without loading Prisma", async () => {
    vi.stubEnv("ALLOW_PUBLIC_REGISTRATION", "");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    const { POST } = await import("../../app/api/auth/register/route");
    const response = await POST(new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({
        name: "Pilot User",
        email: "pilot@example.invalid",
        password: "NotARealPassword123!",
      }),
    }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "REGISTRATION_DISABLED" });
    expect(prismaModuleLoaded).not.toHaveBeenCalled();
  });

  it("returns 503 for registration without loading Prisma when enabled", async () => {
    vi.stubEnv("ALLOW_PUBLIC_REGISTRATION", "true");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost:3000");
    vi.stubEnv("DATABASE_URL", "");
    const { POST } = await import("../../app/api/auth/register/route");
    const response = await POST(new Request("http://localhost:3000/api/auth/register", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({
        name: "Offline Test",
        email: "offline@example.invalid",
        password: "NotARealPassword123!",
      }),
    }));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "DATABASE_UNAVAILABLE" });
    expect(prismaModuleLoaded).not.toHaveBeenCalled();
  });

  it("returns 503 for membership and switch routes before loading database-backed auth", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const [{ GET }, { POST }] = await Promise.all([
      import("../../app/api/auth/memberships/route"),
      import("../../app/api/auth/switch-hotel/route"),
    ]);
    const membershipResponse = await GET();
    const switchResponse = await POST(new Request("http://localhost:3000/api/auth/switch-hotel", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "content-type": "application/json" },
      body: JSON.stringify({ hotelId: "offline-hotel" }),
    }));

    expect(membershipResponse.status).toBe(503);
    expect(switchResponse.status).toBe(503);
    expect(prismaModuleLoaded).not.toHaveBeenCalled();
    expect(authModuleLoaded).not.toHaveBeenCalled();
  });

  it("returns 503 for invitation decisions without loading Prisma", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { POST } = await import("../../app/api/auth/invitations/[id]/route");
    const response = await POST(
      new Request("http://localhost:3000/api/auth/invitations/mem-1", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "accept" }),
      }),
      { params: Promise.resolve({ id: "mem-1" }) }
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "DATABASE_UNAVAILABLE" });
    expect(prismaModuleLoaded).not.toHaveBeenCalled();
    expect(authModuleLoaded).not.toHaveBeenCalled();
  });

  it("returns 503 for NextAuth endpoints without evaluating the Prisma-backed auth config", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const { GET } = await import("../../app/api/auth/[...nextauth]/route");
    const request = new Request("http://localhost:3000/api/auth/providers") as Request & {
      nextUrl: URL;
    };
    Object.defineProperty(request, "nextUrl", { value: new URL(request.url) });
    const response = await GET(request as never, { params: Promise.resolve({ nextauth: ["providers"] }) });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "DATABASE_UNAVAILABLE" });
    expect(authModuleLoaded).not.toHaveBeenCalled();
    expect(nextAuthHandler).not.toHaveBeenCalled();
  });
});
