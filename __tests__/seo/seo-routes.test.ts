import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { faqItems } from "@/components/landing/data/imarishaContent";
import {
  AI_SEARCH_CRAWLERS,
  buildFaqPageJsonLd,
  buildGuideStructuredDataGraph,
  buildOrganizationJsonLd,
  buildRootStructuredDataGraph,
  buildSoftwareApplicationJsonLd,
  buildWebSiteJsonLd,
  getAppBaseUrl,
  getAppMetadataBase,
  PRIVATE_ROBOTS_DISALLOW_PATHS,
  PUBLIC_ROBOTS_ALLOW_PATHS,
  serializeJsonLd,
} from "@/lib/seo";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "--font-mock" }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SEO utilities, robots, sitemap, AI discovery, and root metadata", () => {
  it("resolves canonical base URL safely from APP_URL / NEXTAUTH_URL", () => {
    vi.stubEnv("APP_URL", "");
    vi.stubEnv("NEXTAUTH_URL", "https://hotel.example.com/some/path");
    expect(getAppBaseUrl()).toBe("https://hotel.example.com");
    expect(getAppMetadataBase().toString()).toBe("https://hotel.example.com/");

    vi.stubEnv("APP_URL", 'APP_URL="https://staging.imarishalodge.test/"');
    expect(getAppBaseUrl()).toBe("https://staging.imarishalodge.test");

    vi.stubEnv("APP_URL", "javascript:alert(1)");
    vi.stubEnv("NEXTAUTH_URL", "not-a-valid-url");
    expect(getAppBaseUrl()).toBe("http://localhost:3000");
  });

  it("generates robots.txt rules welcoming search and AI crawlers while disallowing private routes", () => {
    vi.stubEnv("APP_URL", "https://pms.imarishalodge.test");
    const result = robots();
    const rules = Array.isArray(result.rules) ? result.rules : [result.rules];

    const wildcardRule = rules.find((entry) => entry.userAgent === "*");
    expect(wildcardRule).toBeDefined();
    expect(wildcardRule?.allow).toEqual(PUBLIC_ROBOTS_ALLOW_PATHS);
    expect(wildcardRule?.allow).toEqual(
      expect.arrayContaining(["/", "/guide", "/llms.txt", "/llms-full.txt"])
    );
    expect(wildcardRule?.disallow).toEqual(
      expect.arrayContaining(PRIVATE_ROBOTS_DISALLOW_PATHS)
    );

    for (const bot of [
      "OAI-SearchBot",
      "GPTBot",
      "ClaudeBot",
      "PerplexityBot",
      "Google-Extended",
    ]) {
      expect(AI_SEARCH_CRAWLERS).toContain(bot);
      const botRule = rules.find((entry) => entry.userAgent === bot);
      expect(botRule).toBeDefined();
      expect(botRule?.allow).toEqual(PUBLIC_ROBOTS_ALLOW_PATHS);
      expect(botRule?.disallow).toEqual(
        expect.arrayContaining(PRIVATE_ROBOTS_DISALLOW_PATHS)
      );
    }

    expect(result.host).toBe("https://pms.imarishalodge.test");
    expect(result.sitemap).toBe("https://pms.imarishalodge.test/sitemap.xml");
  });

  it("generates sitemap.xml including homepage and operations guide first", () => {
    vi.stubEnv("APP_URL", "https://pms.imarishalodge.test");
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);

    expect(urls).toEqual([
      "https://pms.imarishalodge.test/",
      "https://pms.imarishalodge.test/guide",
      "https://pms.imarishalodge.test/login",
      "https://pms.imarishalodge.test/register",
      "https://pms.imarishalodge.test/privacy",
      "https://pms.imarishalodge.test/terms",
    ]);

    expect(entries[0].priority).toBe(1.0);
    expect(entries[1].priority).toBe(0.9);
    for (const entry of entries) {
      expect(entry.lastModified).toBeInstanceOf(Date);
      expect(entry.priority).toBeGreaterThan(0);
      expect(entry.priority).toBeLessThanOrEqual(1);
    }
  });

  it("builds root layout metadata with OpenGraph, Twitter cards, robots, and structured data graph", async () => {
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
    expect(metadata.robots).toMatchObject({
      index: true,
      follow: true,
    });

    const schema = buildSoftwareApplicationJsonLd("https://pms.imarishalodge.test");
    expect(schema["@type"]).toBe("SoftwareApplication");
    expect(schema.url).toBe("https://pms.imarishalodge.test");
    expect(schema.image).toBe("https://pms.imarishalodge.test/images/hospitality-interior.jpg");
    expect(schema.offers).toMatchObject({
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: 28,
      highPrice: 224,
      offerCount: 5,
    });

    const org = buildOrganizationJsonLd("https://pms.imarishalodge.test");
    expect(org["@type"]).toBe("Organization");
    expect(org.email).toBe("info@imarishalodge.com");

    const site = buildWebSiteJsonLd("https://pms.imarishalodge.test");
    expect(site["@type"]).toBe("WebSite");
    expect(site.url).toBe("https://pms.imarishalodge.test");

    const graph = buildRootStructuredDataGraph("https://pms.imarishalodge.test");
    expect(graph["@context"]).toBe("https://schema.org");
    expect(graph["@graph"].map((node) => node["@type"])).toEqual([
      "Organization",
      "WebSite",
      "SoftwareApplication",
    ]);

    const serialized = serializeJsonLd({ danger: "<script>alert(1)</script>" });
    expect(serialized).not.toContain("<");
    expect(serialized).toContain("\\u003cscript>");
  });

  it("builds FAQPage and Guide TechArticle/BreadcrumbList JSON-LD accurately", () => {
    const faq = buildFaqPageJsonLd(faqItems);
    expect(faq["@type"]).toBe("FAQPage");
    expect(faq.mainEntity.length).toBe(faqItems.length);
    expect(faq.mainEntity[0]).toMatchObject({
      "@type": "Question",
      name: faqItems[0].question,
    });

    const guideGraph = buildGuideStructuredDataGraph("https://pms.imarishalodge.test");
    expect(guideGraph["@graph"].map((node) => node["@type"])).toEqual([
      "TechArticle",
      "BreadcrumbList",
    ]);
  });

  it("ships factual llms.txt and llms-full.txt discovery files in public/", () => {
    const llms = fs.readFileSync(path.join(process.cwd(), "public/llms.txt"), "utf8");
    const llmsFull = fs.readFileSync(
      path.join(process.cwd(), "public/llms-full.txt"),
      "utf8"
    );

    expect(llms).toContain("# Imarisha Lodge System");
    expect(llms).toContain("https://www.imarishalodge.com/guide");
    expect(llms).toContain("info@imarishalodge.com");
    expect(llms).toContain("$1,480");

    expect(llmsFull).toContain("KSh 3,500");
    expect(llmsFull).toContain("KSh 28,000");
    expect(llmsFull).toContain("$28");
    expect(llmsFull).toContain("$224");
    expect(llmsFull).toContain("30-day free trial");
    expect(llmsFull).toContain("9 Dedicated Permission Scopes");
  });

  it("ships an optimized branded og-image.jpg share card under 300 KB", () => {
    const ogStats = fs.statSync(path.join(process.cwd(), "public/og-image.jpg"));
    expect(ogStats.size).toBeGreaterThan(20_000);
    expect(ogStats.size).toBeLessThan(300_000);
  });
});
