import type { MetadataRoute } from "next";
import {
  AI_SEARCH_CRAWLERS,
  getAppBaseUrl,
  PRIVATE_ROBOTS_DISALLOW_PATHS,
  PUBLIC_ROBOTS_ALLOW_PATHS,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getAppBaseUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: PUBLIC_ROBOTS_ALLOW_PATHS,
        disallow: PRIVATE_ROBOTS_DISALLOW_PATHS,
      },
      ...AI_SEARCH_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: PUBLIC_ROBOTS_ALLOW_PATHS,
        disallow: PRIVATE_ROBOTS_DISALLOW_PATHS,
      })),
    ],
    host: baseUrl,
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
