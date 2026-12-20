// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  buildTableProbes,
  classifyResponse,
  listMigratedTables,
  parseArgs,
  runAnonLockdownCheck,
  validateSupabaseBaseUrl,
} from "../../scripts/verify-supabase-anon-lockdown.mjs";

const FAKE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.fake_test_anon_key_value";

describe("verify-supabase-anon-lockdown", () => {
  it("loads all 51 migrated application tables including SQL-only folio tables", () => {
    const tables = listMigratedTables();
    expect(tables).toHaveLength(51);
    expect(tables).toContain("Hotel");
    expect(tables).toContain("User");
    expect(tables).toContain("SubscriptionNotificationOutbox");
    expect(tables).toContain("FolioAdjustment");
    expect(tables).toContain("FolioCorrectionCapacity");
    expect(tables).toContain("FolioFinancialMode");
  });

  it("uses real non-id key columns for tables without an id column", () => {
    expect(buildTableProbes("https://example.supabase.co", "AuthRateLimitBucket")[1].url).toContain("key=eq.");
    expect(buildTableProbes("https://example.supabase.co", "NotificationReceipt")[1].url).toContain("notificationId=eq.");
    expect(buildTableProbes("https://example.supabase.co", "FolioCorrectionCapacity")[1].url).toContain("folioId=eq.");
    expect(buildTableProbes("https://example.supabase.co", "FolioFinancialMode")[1].url).toContain("folioId=eq.");
  });

  it("rejects keys passed on CLI and requires --confirm-staging for --probe-insert", () => {
    expect(parseArgs(["--anon-key", "secret"]).error).toMatch(/environment variables/i);
    expect(parseArgs(["--url", "https://example.supabase.co"]).error).toMatch(/environment variables/i);
    expect(parseArgs(["--probe-insert"]).error).toMatch(/--confirm-staging/);
    expect(parseArgs(["--probe-insert", "--confirm-staging"]).options?.probeInsert).toBe(true);
  });

  it("enforces HTTPS except explicit loopback testing", () => {
    expect(validateSupabaseBaseUrl("http://example.supabase.co").error).toMatch(/https/);
    expect(validateSupabaseBaseUrl("https://user:pass@example.supabase.co").error).toMatch(/credentials/);
    expect(validateSupabaseBaseUrl("http://127.0.0.1:54321", { allowHttpLoopback: true }).origin).toBe("http://127.0.0.1:54321");
    expect(validateSupabaseBaseUrl("https://proj.supabase.co").origin).toBe("https://proj.supabase.co");
  });

  it("classifies 401/403 and PGRST106 as PASS and any 2xx or PGRST205 as FAIL", () => {
    expect(classifyResponse(401, "42501")).toEqual({ outcome: "PASS", reason: "permission_denied_42501" });
    expect(classifyResponse(403, null)).toEqual({ outcome: "PASS", reason: "http_denied" });
    expect(classifyResponse(404, "PGRST106")).toEqual({ outcome: "PASS", reason: "schema_not_exposed_PGRST106" });
    expect(classifyResponse(404, "PGRST205").outcome).toBe("FAIL");
    expect(classifyResponse(200, null).outcome).toBe("FAIL");
    expect(classifyResponse(201, null).outcome).toBe("FAIL");
    expect(classifyResponse(204, null).outcome).toBe("FAIL");
    expect(classifyResponse(500, null).outcome).toBe("FAIL");
  });

  it("fails cleanly without exposing the anon key when env is incomplete", async () => {
    const missingKey = await runAnonLockdownCheck({
      env: { NODE_ENV: "test", SUPABASE_URL: "https://proj.supabase.co" },
      tables: ["Hotel"],
    });
    expect(missingKey.ok).toBe(false);
    expect(missingKey.error).toMatch(/SUPABASE_ANON_KEY/);
  });

  it("passes when every probe returns 401/403 and never leaks the anon key in results", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ code: "42501", message: "permission denied" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      })
    );
    const report = await runAnonLockdownCheck({
      env: { NODE_ENV: "test", SUPABASE_URL: "https://proj.supabase.co", SUPABASE_ANON_KEY: FAKE_ANON_KEY },
      tables: ["Hotel", "AuthRateLimitBucket"],
      fetchImpl: fetchMock,
      probeInsert: true,
    });
    expect(report.ok).toBe(true);
    expect(report.checkedTables).toBe(2);
    expect(report.passedTables).toBe(2);
    expect(report.failedTables).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(JSON.stringify(report)).not.toContain(FAKE_ANON_KEY);
  });

  it("fails when any GET returns 200 even with an empty array, or PATCH/DELETE returns 204", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "GET") {
        return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (init?.method === "PATCH") {
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ code: "42501" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    });
    const report = await runAnonLockdownCheck({
      env: { NODE_ENV: "test", NEXT_PUBLIC_SUPABASE_URL: "https://proj.supabase.co", SUPABASE_ANON_KEY: FAKE_ANON_KEY },
      tables: ["Guest"],
      fetchImpl: fetchMock,
    });
    expect(report.ok).toBe(false);
    expect(report.failedTables).toBe(1);
    expect(report.results[0].checks.map((c) => c.outcome)).toEqual(["FAIL", "FAIL", "PASS"]);
    expect(JSON.stringify(report)).not.toContain(FAKE_ANON_KEY);
  });

  it("fails cleanly on network errors without throwing or leaking secrets", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error(`network failure containing ${FAKE_ANON_KEY}`);
    });
    const report = await runAnonLockdownCheck({
      env: { NODE_ENV: "test", SUPABASE_URL: "https://proj.supabase.co", SUPABASE_ANON_KEY: FAKE_ANON_KEY },
      tables: ["Hotel"],
      fetchImpl: fetchMock,
    });
    expect(report.ok).toBe(false);
    expect(report.results[0].checks.every((c) => c.reason === "network_error")).toBe(true);
    expect(JSON.stringify(report)).not.toContain(FAKE_ANON_KEY);
  });
});
