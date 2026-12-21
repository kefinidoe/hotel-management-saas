// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/register/route";

const ORIGIN = "https://hotel.example.test";

function makeRegisterRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}/api/auth/register`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: ORIGIN,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/auth/register origin and flag enforcement", () => {
  it.each([undefined, "", "false", "FALSE", "0", "1", "yes", "on"])(
    "fails closed with 403 REGISTRATION_DISABLED when ALLOW_PUBLIC_REGISTRATION=%s",
    async (flag) => {
      vi.stubEnv("NEXTAUTH_URL", ORIGIN);
      vi.stubEnv("DATABASE_URL", "");
      if (flag === undefined) delete process.env.ALLOW_PUBLIC_REGISTRATION;
      else vi.stubEnv("ALLOW_PUBLIC_REGISTRATION", flag);

      const res = await POST(makeRegisterRequest({
        name: "Pilot User",
        email: "pilot@example.test",
        password: "StrongPassword123!",
      }));
      expect(res.status).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const json = await res.json();
      expect(json.error).toBe("REGISTRATION_DISABLED");
    }
  );

  it("rejects cross-site, same-site, and mismatched Origin requests with 403 CSRF_ORIGIN_INVALID", async () => {
    vi.stubEnv("NEXTAUTH_URL", ORIGIN);
    vi.stubEnv("ALLOW_PUBLIC_REGISTRATION", "true");
    vi.stubEnv("DATABASE_URL", "");

    const cases: Array<Record<string, string>> = [
      { origin: "https://attacker.example" },
      { origin: ORIGIN, "sec-fetch-site": "cross-site" },
      { origin: "https://other.example.test", "sec-fetch-site": "same-site" },
      { origin: "", "sec-fetch-site": "cross-site" },
      { origin: "", "sec-fetch-site": "same-site" },
    ];

    for (const headers of cases) {
      const reqHeaders: Record<string, string> = { "Content-Type": "application/json", ...headers };
      if (reqHeaders.origin === "") delete reqHeaders.origin;
      const res = await POST(new Request(`${ORIGIN}/api/auth/register`, {
        method: "POST",
        headers: reqHeaders,
        body: JSON.stringify({ name: "Test", email: "t@example.test", password: "StrongPassword123!" }),
      }));
      expect(res.status).toBe(403);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect((await res.json()).error).toBe("CSRF_ORIGIN_INVALID");
    }
  });
});
