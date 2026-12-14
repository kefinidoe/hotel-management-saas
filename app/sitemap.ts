import type { MetadataRoute } from "next";
import { getAppBaseUrl, PUBLIC_SITEMAP_PATHS } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getAppBaseUrl();
  const lastModified = new Date();
  return PUBLIC_SITEMAP_PATHS.map((entry) => ({
    url: new URL(entry.path, baseUrl).toString(),
    lastModified,
    changeFrequency: entry.changeFrequency,
    priority: entry.priority,
  }));
}
