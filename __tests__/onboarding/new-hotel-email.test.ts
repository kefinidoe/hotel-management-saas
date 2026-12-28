import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getNewHotelAdminEmailConfig,
  sendNewHotelOnboardedEmail,
} from "@/lib/transactional-email";

afterEach(() => {
  vi.unstubAllEnvs();
});

const SAMPLE_INPUT = {
  hotelId: "hotel_123",
  hotelName: "Savannah View Lodge",
  hotelSlug: "savannah-view-lodge",
  ownerName: "Grace Wanjiku",
  ownerEmail: "grace@savannahview.co.ke",
  hotelEmail: "reservations@savannahview.co.ke",
  phone: "+254700123456",
  address: "Nakuru, Kenya",
  currency: "KES",
  timezone: "Africa/Nairobi",
  planId: "BAND_1_10",
  trialEndsAt: "2027-01-27T12:00:00.000Z",
  idempotencyKey: "hotel-onboarded/hotel_123",
};

describe("new hotel onboarded admin email notification", () => {
  it("resolves recipient from SUBSCRIPTION_ADMIN_EMAIL and falls back to DEMO_REQUEST_EMAIL", () => {
    vi.stubEnv("RESEND_API_KEY", "re_test_123");
    vi.stubEnv("SUBSCRIPTION_EMAIL_FROM", "Imarisha Lodge System <no-reply@imarishalodge.com>");
    vi.stubEnv("SUBSCRIPTION_ADMIN_EMAIL", "admin@example.com");
    vi.stubEnv("DEMO_REQUEST_EMAIL", "demo@example.com");

    expect(getNewHotelAdminEmailConfig()).toMatchObject({
      enabled: true,
      to: "admin@example.com",
    });

    vi.stubEnv("SUBSCRIPTION_ADMIN_EMAIL", "");
    expect(getNewHotelAdminEmailConfig()).toMatchObject({
      enabled: true,
      to: "demo@example.com",
    });

    vi.stubEnv("DEMO_REQUEST_EMAIL", "not-an-email");
    expect(getNewHotelAdminEmailConfig().enabled).toBe(false);
  });

  it("returns disabled without calling fetch when email config is disabled", async () => {
    const fetchSpy = vi.fn();
    const result = await sendNewHotelOnboardedEmail(
      SAMPLE_INPUT,
      { enabled: false, apiKey: "", from: "", to: "" },
      fetchSpy as unknown as typeof fetch
    );

    expect(result).toEqual({ status: "disabled" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends a branded HTML + text email with safe escaping and reply_to set to the owner", async () => {
    vi.stubEnv("NEXTAUTH_URL", "https://www.imarishalodge.com");
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ id: "email_abc123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const result = await sendNewHotelOnboardedEmail(
      {
        ...SAMPLE_INPUT,
        hotelName: "Blue <Script>\r\nLodge",
        ownerName: "Owner & Co",
      },
      {
        enabled: true,
        apiKey: "re_test_123",
        from: "Imarisha Lodge System <no-reply@imarishalodge.com>",
        to: "kelvinmwangi1744@gmail.com",
      },
      fetchSpy as unknown as typeof fetch
    );

    expect(result).toEqual({ status: "accepted", providerId: "email_abc123" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe(
      "hotel-onboarded/hotel_123"
    );

    const payload = JSON.parse(String(init.body));
    expect(payload.to).toEqual(["kelvinmwangi1744@gmail.com"]);
    expect(payload.reply_to).toBe("grace@savannahview.co.ke");
    expect(payload.subject).not.toContain("\r");
    expect(payload.subject).not.toContain("\n");
    expect(payload.html).toContain("&lt;Script&gt;");
    expect(payload.html).toContain("Owner &amp; Co");
    expect(payload.html).toContain("https://www.imarishalodge.com/platform/hotels");
    expect(payload.text).toContain("Blue <Script> Lodge");
    expect(payload.text).toContain("2027-01-27");
  });

  it("maps provider failures and network errors to rejected/unknown cleanly", async () => {
    const rejected = await sendNewHotelOnboardedEmail(
      SAMPLE_INPUT,
      { enabled: true, apiKey: "re_test", from: "no-reply@imarishalodge.com", to: "admin@example.com" },
      vi.fn(async () => new Response("bad request", { status: 422 })) as unknown as typeof fetch
    );
    expect(rejected).toEqual({ status: "rejected", httpStatus: 422 });

    const serverErr = await sendNewHotelOnboardedEmail(
      SAMPLE_INPUT,
      { enabled: true, apiKey: "re_test", from: "no-reply@imarishalodge.com", to: "admin@example.com" },
      vi.fn(async () => new Response("oops", { status: 503 })) as unknown as typeof fetch
    );
    expect(serverErr).toEqual({ status: "unknown" });

    const netErr = await sendNewHotelOnboardedEmail(
      SAMPLE_INPUT,
      { enabled: true, apiKey: "re_test", from: "no-reply@imarishalodge.com", to: "admin@example.com" },
      vi.fn(async () => {
        throw new Error("timeout");
      }) as unknown as typeof fetch
    );
    expect(netErr).toEqual({ status: "unknown" });
  });
});
