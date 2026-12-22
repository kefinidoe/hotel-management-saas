import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import manifest from "@/app/manifest";

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "--font-mock" }),
}));

const ROOT = resolve(__dirname, "../..");

describe("Imarisha Lodge System brand icons and web manifest", () => {
  it("provides all favicon, app icon, apple-icon, manifest, and brand mark assets", () => {
    const requiredAssets = [
      "app/favicon.ico",
      "app/icon.png",
      "app/apple-icon.png",
      "public/icon-192.png",
      "public/icon-512.png",
      "public/images/imarisha-mark.png",
    ];
    for (const rel of requiredAssets) {
      const fullPath = resolve(ROOT, rel);
      expect(existsSync(fullPath), `missing ${rel}`).toBe(true);
      expect(statSync(fullPath).size, `empty ${rel}`).toBeGreaterThan(500);
    }
  });

  it("exposes Imarisha Lodge System web app manifest with 192 and 512 icons", () => {
    const data = manifest();
    expect(data.name).toBe("Imarisha Lodge System");
    expect(data.id).toBe("/");
    expect(data.scope).toBe("/");
    expect(data.short_name).toBe("Imarisha");
    expect(data.start_url).toBe("/");
    expect(data.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ src: "/icon-192.png", sizes: "192x192", type: "image/png" }),
        expect.objectContaining({ src: "/icon-512.png", sizes: "512x512", type: "image/png" }),
      ])
    );
  });

  it("declares favicon, icon, shortcut, and apple-icon in root layout metadata", async () => {
    const { generateMetadata } = await import("@/app/layout");
    const metadata = generateMetadata();
    expect(metadata.icons).toEqual({
      icon: [
        { url: "/favicon.ico?v=2", sizes: "any" },
        { url: "/icon.png?v=2", type: "image/png", sizes: "64x64" },
        { url: "/icon-192.png?v=2", type: "image/png", sizes: "192x192" },
      ],
      shortcut: ["/favicon.ico?v=2"],
      apple: [{ url: "/apple-icon.png?v=2", sizes: "180x180", type: "image/png" }],
    });
  });
});
