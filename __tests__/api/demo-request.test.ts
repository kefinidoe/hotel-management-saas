import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const limitAuthRequestMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth-rate-limit", () => ({
  limitAuthRequest: limitAuthRequestMock,
}));

import { POST } from "@/app/api/demo-request/route";

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request("https://imarishalodge.test/api/demo-request", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...headers,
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
    limitAuthRequestMock.mockReset();
    limitAuthRequestMock.mockResolvedValue(null);
    vi.stubEnv("DATABASE_URL", "postgresql://fixture@127.0.0.1:5432/fixture");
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

    const req = makeRequest(validPayload, { "x-forwarded-for": "203.0.113.10" });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(limitAuthRequestMock).toHaveBeenCalledOnce();
    expect(limitAuthRequestMock).toHaveBeenCalledWith(req, "demoRequest", validPayload.businessEmail);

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

    expect(limitAuthRequestMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("silently drops honeypot submissions without sending email or consuming rate budget", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(makeRequest({ ...validPayload, honeypot: "http://spam.bot" }));
    expect(res.status).toBe(200);
    expect(limitAuthRequestMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 429 and preserves Retry-After when the shared rate limiter rejects the request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    limitAuthRequestMock.mockResolvedValue(
      NextResponse.json(
        { error: "RATE_LIMITED" },
        { status: 429, headers: { "Retry-After": "42", "Cache-Control": "no-store" } }
      )
    );

    const blocked = await POST(makeRequest(validPayload));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBe("42");
    expect(blocked.headers.get("Cache-Control")).toBe("no-store");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when the database is unconfigured for rate limiting", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("DATABASE_URL", "");

    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(503);
    expect(limitAuthRequestMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed with 503 when the shared rate-limit store is unavailable", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    limitAuthRequestMock.mockResolvedValue(
      NextResponse.json({ error: "RATE_LIMIT_UNAVAILABLE" }, { status: 503, headers: { "Cache-Control": "no-store" } })
    );

    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 503 when email delivery is unconfigured without leaking secrets", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const res = await POST(makeRequest(validPayload));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).not.toContain("RESEND_API_KEY");
  });

  it("rejects oversized request bodies with 413 before parsing or calling the rate limiter", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const req = new Request("https://imarishalodge.test/api/demo-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...validPayload, message: "x".repeat(20_000) }),
    });
    const res = await POST(req);
    expect(res.status).toBe(413);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(limitAuthRequestMock).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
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
