import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GET as cronGet, maxDuration as cronMaxDuration } from "@/app/api/cron/subscription-notifications/route";

const ROOT = resolve(__dirname, "../..");

describe("Vercel production deployment readiness", () => {
  it("declares a valid daily cron schedule for subscription notifications in vercel.json", () => {
    const raw = readFileSync(resolve(ROOT, "vercel.json"), "utf8");
    const parsed = JSON.parse(raw) as { crons?: Array<{ path: string; schedule: string }> };
    expect(Array.isArray(parsed.crons)).toBe(true);
    expect(parsed.crons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "/api/cron/subscription-notifications",
          schedule: "0 5 * * *",
        }),
      ])
    );
  });

  it("exports a Vercel-compatible GET handler and extended maxDuration on the cron endpoint", () => {
    expect(typeof cronGet).toBe("function");
    expect(cronMaxDuration).toBeGreaterThanOrEqual(30);
  });
});
