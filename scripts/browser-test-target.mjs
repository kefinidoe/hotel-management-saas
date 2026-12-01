import { assertNoLibpqTargetOverrides } from "./rehearsal-target-safety.mjs";

/** Guard the mutation-heavy browser harness. Naming and loopback checks are
 * necessary, not proof: the operator must also ensure the locally served app
 * uses this same disposable database. No remote target is accepted. */
export function assertBrowserTestTargets(base, databaseUrl) {
  let app, db;
  try { app = new URL(base); db = new URL(databaseUrl); }
  catch { throw new Error("Browser verification requires explicit loopback app and disposable database URLs."); }
  const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
  if (app.protocol !== "http:" || !loopback.has(app.hostname) || app.username || app.password || app.pathname !== "/" || app.search || app.hash) {
    throw new Error("Browser verification refuses non-loopback or non-HTTP application targets.");
  }
  if (!["postgres:", "postgresql:"].includes(db.protocol) || !loopback.has(db.hostname) || db.hash ||
      !/^\/(?:hotel_verify_|hotel_saas_demo_|hotel_saas_test_|hms_test_)[a-z0-9_]+$/i.test(db.pathname)) {
    throw new Error("Browser verification requires a named loopback disposable database.");
  }
  assertNoLibpqTargetOverrides(db);
}
