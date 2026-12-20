// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const executeRawMock = vi.hoisted(() => vi.fn());
const queryRawMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $executeRaw: executeRawMock,
    $queryRaw: queryRawMock,
  },
}));

import { limitAuthRequest } from "@/lib/auth-rate-limit";

function makeRequest(headers: Record<string, string> = {}) {
  return new Request("https://hotel.example.test/api/demo-request", {
    method: "POST",
    headers,
  });
}

describe("limitAuthRequest trusted-IP and fail-closed behavior", () => {
  beforeEach(() => {
    executeRawMock.mockReset();
    queryRawMock.mockReset();
    executeRawMock.mockResolvedValue(0);
    queryRawMock.mockResolvedValue([{ attempts: 1, retrySeconds: 900 }]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("ignores spoofed x-forwarded-for when TRUSTED_IP_HEADER is unset", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "");
    const res = await limitAuthRequest(
      makeRequest({ "x-forwarded-for": "198.51.100.42" }),
      "demoRequest",
      "lead@hotel.test"
    );
    expect(res).toBeNull();
    // Only the account bucket should be inserted — never an ip bucket from spoofed headers.
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    const key = String(queryRawMock.mock.calls[0][1]);
    expect(key.startsWith("demoRequest:account:")).toBe(true);
  });

  it("uses only the configured TRUSTED_IP_HEADER and rejects multi-IP lists", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-platform-client-ip");
    await limitAuthRequest(
      makeRequest({
        "x-platform-client-ip": "203.0.113.10",
        "x-forwarded-for": "198.51.100.1",
      }),
      "demoRequest",
      "lead@hotel.test"
    );
    expect(queryRawMock).toHaveBeenCalledTimes(2);
    const keys = queryRawMock.mock.calls.map((c) => String(c[1]));
    expect(keys[0].startsWith("demoRequest:account:")).toBe(true);
    expect(keys[1].startsWith("demoRequest:ip:")).toBe(true);

    queryRawMock.mockClear();
    await limitAuthRequest(
      makeRequest({ "x-platform-client-ip": "203.0.113.10, 198.51.100.1" }),
      "demoRequest",
      "lead@hotel.test"
    );
    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(String(queryRawMock.mock.calls[0][1]).startsWith("demoRequest:account:")).toBe(true);
  });

  it("returns 429 with Retry-After and no-store when demoRequest exceeds 5 attempts", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "");
    queryRawMock.mockResolvedValue([{ attempts: 6, retrySeconds: 120 }]);
    const res = await limitAuthRequest(makeRequest(), "demoRequest", "lead@hotel.test");
    expect(res?.status).toBe(429);
    expect(res?.headers.get("Retry-After")).toBe("120");
    expect(res?.headers.get("Cache-Control")).toBe("no-store");
    expect(await res?.json()).toEqual({ error: "RATE_LIMITED" });
  });

  it("fails closed with 503 when the PostgreSQL bucket store throws", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "");
    executeRawMock.mockRejectedValue(new Error("connection refused"));
    const res = await limitAuthRequest(makeRequest(), "demoRequest", "lead@hotel.test");
    expect(res?.status).toBe(503);
    expect(res?.headers.get("Cache-Control")).toBe("no-store");
    expect(await res?.json()).toEqual({ error: "RATE_LIMIT_UNAVAILABLE" });
  });
});
