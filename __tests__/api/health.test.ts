import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { prismaModuleLoaded, queryRawMock, getTokenMock } = vi.hoisted(() => ({
  prismaModuleLoaded: vi.fn(),
  queryRawMock: vi.fn(),
  getTokenMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  prismaModuleLoaded();
  return {
    prisma: {
      $queryRaw: queryRawMock,
    },
  };
});

vi.mock("next-auth/jwt", () => ({
  getToken: getTokenMock,
}));

describe("GET /api/health", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 200 ok with no-store when database probe succeeds", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://probe_user:probe_pass@127.0.0.1:5432/probe_db");
    queryRawMock.mockResolvedValueOnce([{ "?column?": 1 }]);

    const { GET } = await import("@/app/api/health/route");
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({
      status: "ok",
      database: "ok",
    });
    expect(typeof body.timestamp).toBe("string");
    expect(Number.isFinite(Date.parse(body.timestamp))).toBe(true);
    expect(prismaModuleLoaded).toHaveBeenCalledTimes(1);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
  });

  it("returns 503 degraded without loading prisma when DATABASE_URL is absent", async () => {
    vi.stubEnv("DATABASE_URL", "");

    const { GET } = await import("@/app/api/health/route");
    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({
      status: "degraded",
      database: "unavailable",
    });
    expect(prismaModuleLoaded).not.toHaveBeenCalled();
    expect(queryRawMock).not.toHaveBeenCalled();
  });

  it("returns 503 degraded without leaking credentials or error details when probe fails", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://secret_user:secret_pass@db.internal:5432/prod_db");
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    queryRawMock.mockRejectedValueOnce(
      new Error("connect ECONNREFUSED postgresql://secret_user:secret_pass@db.internal:5432/prod_db")
    );

    const { GET } = await import("@/app/api/health/route");
    const response = await GET();
    const rawText = await response.text();
    const body = JSON.parse(rawText);

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body).toEqual({
      status: "degraded",
      database: "unavailable",
      timestamp: body.timestamp,
    });
    expect(rawText).not.toContain("secret_user");
    expect(rawText).not.toContain("secret_pass");
    expect(rawText).not.toContain("db.internal");
    expect(rawText).not.toContain("ECONNREFUSED");
    consoleSpy.mockRestore();
  });

  it("passes unauthenticated GET/HEAD /api/health through middleware while guarding mutations and sibling paths", async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://hotel.example.test");
    vi.stubEnv("DATABASE_URL", "");
    getTokenMock.mockResolvedValue(null);

    const { middleware } = await import("@/middleware");

    for (const method of ["GET", "HEAD"]) {
      const res = await middleware(
        new NextRequest("https://hotel.example.test/api/health", { method })
      );
      expect(res.headers.get("x-middleware-next")).toBe("1");
    }
    expect(getTokenMock).not.toHaveBeenCalled();

    const postRes = await middleware(
      new NextRequest("https://hotel.example.test/api/health", {
        method: "POST",
        headers: { origin: "https://hotel.example.test", "sec-fetch-site": "same-origin" },
      })
    );
    expect(postRes.status).toBe(401);

    const siblingRes = await middleware(
      new NextRequest("https://hotel.example.test/api/healthy")
    );
    expect(siblingRes.status).toBe(401);
  });
});
