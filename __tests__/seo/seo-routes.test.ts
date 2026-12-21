import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import {
  buildSoftwareApplicationJsonLd,
  getAppBaseUrl,
  getAppMetadataBase,
  serializeJsonLd,
} from "@/lib/seo";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "--font-mock" }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SEO utilities, robots, sitemap, and root metadata", () => {
  it("resolves canonical base URL safely from APP_URL / NEXTAUTH_URL", () => {
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "https://hotel.example.com/some/path");
    expect(getAppBaseUrl()).toBe("https://hotel.example.com");
    expect(getAppMetadataBase().toString()).toBe("https://hotel.example.com/");

    vi.stubEnv("APP_URL", "APP_URL=\"https://staging.imarishalodge.test/\"");
    expect(getAppBaseUrl()).toBe("https://staging.imarishalodge.test");

    vi.stubEnv("APP_URL", "javascript:alert(1)");
    vi.stubEnv("NEXTAUTH_URL", "not-a-valid-url");
    expect(getAppBaseUrl()).toBe("http://localhost:3000");
  });

  it("generates robots.txt rules allowing public pages and disallowing private routes", () => {
    vi.stubEnv("APP_URL", "https://pms.imarishalodge.test");
    const result = robots();

    const rule = Array.isArray(result.rules) ? result.rules[0] : result.rules;
    expect(rule.userAgent).toBe("*");
    expect(rule.allow).toEqual(["/", "/login", "/register", "/privacy", "/terms"]);
    expect(rule.disallow).toEqual(
      expect.arrayContaining([
        "/api/",
        "/dashboard/",
        "/platform/",
        "/access",
        "/onboarding",
        "/select-hotel",
        "/forgot-password",
        "/reset-password",
      ])
    );
    expect(result.sitemap).toBe("https://pms.imarishalodge.test/sitemap.xml");
  });

  it("generates sitemap.xml with valid public URLs only", () => {
    vi.stubEnv("APP_URL", "https://pms.imarishalodge.test");
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);

    expect(urls).toEqual([
      "https://pms.imarishalodge.test/login",
      "https://pms.imarishalodge.test/register",
      "https://pms.imarishalodge.test/privacy",
      "https://pms.imarishalodge.test/terms",
    ]);
    for (const entry of entries) {
      expect(entry.lastModified).toBeInstanceOf(Date);
      expect(entry.priority).toBeGreaterThan(0);
      expect(entry.priority).toBeLessThanOrEqual(1);
    }
  });

  it("builds root layout metadata with OpenGraph, Twitter cards, and safe JSON-LD", async () => {
    vi.stubEnv("APP_URL", "https://pms.imarishalodge.test");
    const { generateMetadata } = await import("@/app/layout");
    const metadata = generateMetadata();

    expect(metadata.metadataBase?.toString()).toBe("https://pms.imarishalodge.test/");
    expect(metadata.openGraph).toMatchObject({
      type: "website",
      siteName: "Imarisha Lodge System",
      url: "/",
    });
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
    });

    const schema = buildSoftwareApplicationJsonLd("https://pms.imarishalodge.test");
    expect(schema["@type"]).toBe("SoftwareApplication");
    expect(schema.url).toBe("https://pms.imarishalodge.test");
    expect(schema.image).toBe("https://pms.imarishalodge.test/images/hospitality-interior.jpg");

    const serialized = serializeJsonLd({ danger: "<script>alert(1)</script>" });
    expect(serialized).not.toContain("<");
    expect(serialized).toContain("\\u003cscript>");
  });
});
