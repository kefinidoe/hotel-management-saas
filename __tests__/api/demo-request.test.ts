import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/demo-request/route";
import { resetDemoRequestRateLimitForTests } from "@/lib/demo-request-rate-limit";

function makeRequest(body: unknown, ip = "203.0.113.10") {
  return new Request("https://imarishalodge.test/api/demo-request", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

const validPayload = {
  fullName: "Amina Otieno",
  businessEmail: "amina@savannalodge.co.ke",
  hotelName: "Savanna Ridge <Lodge>",
  phoneNumber: "+254712345678",
  country: "Kenya",
  roomCount: 32,
  message: "Looking for front desk, housekeeping & restaurant POS.",
};

describe("POST /api/demo-request", () => {
  beforeEach(() => {
    resetDemoRequestRateLimitForTests();
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("SUBSCRIPTION_EMAIL_FROM", "Imarisha Lodge <no-reply@imarishalodge.test>");
    vi.stubEnv("SUBSCRIPTION_ADMIN_EMAIL", "owner@imarishalodge.test");
    vi.stubEnv("DEMO_REQUEST_EMAIL", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("delivers validated demo inquiries via Resend with escaped HTML and reply_to", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () =>
      new Response(JSON.stringify({ id: "email_demo_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    const sent = JSON.parse(String(init?.body));
    expect(sent.to).toEqual(["owner@imarishalodge.test"]);
    expect(sent.reply_to).toBe("amina@savannalodge.co.ke");
    expect(sent.html).toContain("Savanna Ridge &lt;Lodge&gt;");
    expect(sent.html).not.toContain("<Lodge>");
  });

  it("rejects invalid payloads and unexpected fields with 400", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const badEmail = await POST(makeRequest({ ...validPayload, businessEmail: "not-an-email" }));
    expect(badEmail.status).toBe(400);

    const extraField = await POST(makeRequest({ ...validPayload, to: "attacker@evil.test" }));
    expect(extraField.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("silently drops honeypot submissions without sending email", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(makeRequest({ ...validPayload, honeypot: "http://spam.bot" }));
    expect(res.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("enforces per-IP rate limiting with 429", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ id: "email_ok" }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < 5; i++) {
      const res = await POST(makeRequest(validPayload, "198.51.100.7"));
      expect(res.status).toBe(200);
    }
    const blocked = await POST(makeRequest(validPayload, "198.51.100.7"));
    expect(blocked.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("returns 503 when email delivery is unconfigured without leaking secrets", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).not.toContain("RESEND_API_KEY");
  });

  it("treats malformed recipient addresses in env as unconfigured instead of sending invalid Resend payloads", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("DEMO_REQUEST_EMAIL", "info@imarishalodge.com>");
    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
