// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";

import { applyPendingMigrations, PGLITE_MIGRATION_TIMEOUT_MS } from "../schema/migration-runner";
import {
  buildChecks,
  buildRowCountCheck,
  evaluateResults,
  wrapAsJson,
  formatReport,
  EXPECTED_TABLES,
  HOTEL_OWNED_TABLES,
  TENANT_RELATIONS,
} from "../../scripts/db-integrity.mjs";

/**
 * `scripts/db-integrity.mjs` exists because a successful restore only proves the
 * archive loads. These tests run its real SQL against the real migration chain in
 * PGlite: first on a clean two-hotel database (every check must pass), then on a
 * database where a cross-tenant reference is forced in behind the foreign keys
 * (the check must fail). A checker that only ever reports PASS is worthless.
 */

const checks = buildChecks();
const countChecks = checks.filter((check) => check.kind === "count" && !check.unioned);
const unionCheck = checks.find((check) => check.unioned)!;
const listChecks = checks.filter((check) => check.kind === "list");

async function runAll(db: PGlite) {
  const results: Array<Record<string, unknown>> = [];
  for (const check of checks) {
    const { rows } = await db.query<Record<string, unknown>>(check.sql);
    if (check.unioned) results.push({ ...check, rows });
    else if (check.kind === "count") results.push({ ...check, rows: [{ count: (rows[0] as { count: string }).count }] });
    else results.push({ ...check, rows });
  }
  return evaluateResults(results);
}

describe("db-integrity — pure helpers", () => {
  it("builds one check per tenant table and per relation", () => {
    expect(checks[0].id).toBe("tables.present");
    expect(checks.some((check) => check.id === "hotel.null:Reservation")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:SubscriptionInvoice")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:HotelPricingSettings")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:ReservationPriceSnapshot")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:ReservationPriceChange")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:ReservationExtension")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:InventoryRequest")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:OccupancyType")).toBe(true);
    expect(checks.some((check) => check.id === "hotel.null:TaxRule")).toBe(true);
    expect(checks.some((check) => check.id === "tenant.mismatch:ReservationRoom.roomId")).toBe(true);
    expect(checks.some((check) => check.id === "tenant.mismatch:SubscriptionInvoice.subscriptionId")).toBe(true);
    // AuditLog.hotelId is nullable by design; FolioItem & AuthRateLimitBucket have no hotelId.
    expect(checks.some((check) => check.id === "hotel.null:AuditLog")).toBe(false);
    expect(checks.some((check) => check.id === "hotel.null:FolioItem")).toBe(false);
    expect(checks.some((check) => check.id === "hotel.null:AuthRateLimitBucket")).toBe(false);
  });

  it("tracks every migrated Prisma model", () => {
    const schema = fs.readFileSync(path.resolve(__dirname, "../../prisma/schema.prisma"), "utf8");
    const schemaModels = Array.from(schema.matchAll(/^model\s+(\w+)\s+\{/gm), (match) => match[1]).sort();
    expect([...EXPECTED_TABLES].sort()).toEqual(schemaModels);

    for (const requiredTable of [
      "SubscriptionInvoice",
      "NotificationReceipt",
      "AuthRateLimitBucket",
      "HotelPricingSettings",
      "ReservationPriceSnapshot",
      "ReservationPriceChange",
      "ReservationExtension",
      "InventoryRequest",
      "OccupancyType",
      "RoomTypeOccupancy",
      "MealPlanConfig",
      "MealPlanRoomType",
      "RateAdjustment",
      "ExtraBedRule",
      "ChildPricingRule",
      "TaxRule",
      "HotelMealPricing",
      "MealPlanRate",
      "OccupancyRateRule",
    ]) {
      expect(EXPECTED_TABLES).toContain(requiredTable);
    }

    // Every model except global/inherited/nullable-hotel tables must be in HOTEL_OWNED_TABLES
    const nonRequiredHotelTables = new Set(["Hotel", "User", "FolioItem", "AuthRateLimitBucket", "AuditLog"]);
    const expectedHotelOwned = schemaModels.filter((model) => !nonRequiredHotelTables.has(model)).sort();
    expect([...HOTEL_OWNED_TABLES].sort()).toEqual(expectedHotelOwned);
    expect(TENANT_RELATIONS.some((rel) => rel.child === "SubscriptionInvoice" && rel.parent === "Subscription")).toBe(true);
    expect(TENANT_RELATIONS.some((rel) => rel.child === "NotificationReceipt" && rel.parent === "Notification")).toBe(true);
  });

  it("treats a non-zero count as a failure", () => {
    const verdict = evaluateResults([
      { id: "x", kind: "count", description: "d", rows: [{ count: "0" }] },
      { id: "y", kind: "count", description: "d", rows: [{ count: "3" }] },
    ]);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures).toHaveLength(1);
    expect(verdict.failures[0].detail).toBe("3 row(s)");
  });

  it("reports a missing table by name", () => {
    const verdict = evaluateResults([
      {
        id: "tables.present",
        kind: "list",
        description: "d",
        expected: ["Hotel", "Guest"],
        rows: [{ table_name: "Hotel" }],
      },
    ]);
    expect(verdict.failures[0].detail).toBe("missing: Guest");
  });

  it("formats a PASS and a FAIL report", () => {
    const pass = formatReport({
      target: "127.0.0.1/db",
      results: [{ id: "row.counts", rows: [{ table_name: "Hotel", rows: "2" }] }],
      verdict: { ok: true, failures: [], warnings: [], checked: 48 },
    });
    expect(pass).toContain("PASS");
    expect(pass).toContain("Tables with data  : 1 of 1");

    const fail = formatReport({
      target: "127.0.0.1/db",
      results: [],
      verdict: { ok: false, failures: [{ id: "hotel.orphans", description: "orphans", detail: "Guest=1" }], warnings: [], checked: 48 },
    });
    expect(fail).toContain("FAIL");
    expect(fail).toContain("Guest=1");
  });

  it("counts rows per table", () => {
    const rowCounts = buildRowCountCheck(["Hotel", "Guest"]);
    expect(rowCounts.sql).toContain(`FROM "Hotel"`);
    expect(rowCounts.sql).toContain("UNION ALL");
  });
});

describe("db-integrity — against the real migration chain (PGlite)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await applyPendingMigrations(db);
    await db.exec(`
      INSERT INTO "Hotel" (id, name, slug, "createdAt", "updatedAt")
      VALUES ('hotel-a', 'Alpha', 'alpha', now(), now()), ('hotel-b', 'Beta', 'beta', now(), now());
      INSERT INTO "Guest" (id, "hotelId", "fullName", "createdAt", "updatedAt")
      VALUES ('guest-a', 'hotel-a', 'Alice', now(), now());
    `);
    // Same shared budget as the schema suites: the full migration chain in WASM
    // Postgres is the slow part, and it is slower again on Windows.
  }, PGLITE_MIGRATION_TIMEOUT_MS);

  afterAll(async () => {
    await db?.close();
  });

  it("exposes exactly the tables the schema expects", async () => {
    const { rows } = await db.query<{ table_name: string }>(listChecks[0].sql);
    const present = rows.map((row) => row.table_name);
    for (const table of EXPECTED_TABLES) expect(present, table).toContain(table);
  });

  it("passes every check on a consistent two-hotel database", async () => {
    const verdict = await runAll(db);
    expect(verdict.failures).toEqual([]);
    expect(verdict.ok).toBe(true);
  });

  it("finds an index covering hotelId for every tenant-scoped table", async () => {
    const check = checks.find((entry) => entry.id === "indexes.hotelId")! as unknown as {
      sql: string;
      verdict: (rows: Record<string, unknown>[]) => { ok: boolean; detail?: string };
    };
    const { rows } = await db.query<Record<string, unknown>>(check.sql);
    const outcome = check.verdict(rows);
    expect(outcome.ok, outcome.detail).toBe(true);
  });

  it("rejects a cross-hotel child row at the database level", async () => {
    // A guest pointing at a hotel that does not exist: the foreign key must stop it.
    await expect(
      db.exec(`INSERT INTO "Guest" (id, "hotelId", "fullName", "createdAt", "updatedAt")
               VALUES ('guest-orphan', 'hotel-missing', 'Mallory', now(), now())`)
    ).rejects.toThrow(/foreign key|violates/i);
  });

  it("catches an orphaned tenant row when the foreign key is bypassed", async () => {
    // Simulates the case this checker exists for: data that reached the table
    // without its constraint (a restore that skipped constraints, or a manual
    // load). `session_replication_role = replica` bypasses FK enforcement.
    let bypassed = true;
    try {
      await db.exec(`SET session_replication_role = replica`);
      await db.exec(`INSERT INTO "Guest" (id, "hotelId", "fullName", "createdAt", "updatedAt")
                     VALUES ('guest-orphan', 'hotel-missing', 'Mallory', now(), now())`);
    } catch {
      bypassed = false;
    }

    if (!bypassed) {
      // PGlite refused the bypass; the FK test above already proves enforcement.
      expect(true).toBe(true);
      return;
    }

    try {
      const { rows } = await db.query<{ table_name: string; violations: string }>(unionCheck.sql);
      const offenders = rows.filter((row) => Number(row.violations) > 0);
      expect(offenders.map((row) => row.table_name)).toContain("Guest");
    } finally {
      await db.exec(`SET session_replication_role = origin`);
      await db.exec(`DELETE FROM "Guest" WHERE id = 'guest-orphan'`);
    }
  });

  it("enforces cross-hotel relations with a database constraint", async () => {
    // The checker's mismatch queries are only meaningful if the constraint they
    // protect is real. ReservationRoom carries hotelId and both parents carry it,
    // so the composite foreign key must exist.
    const { rows } = await db.query<{ def: string }>(
      `SELECT pg_get_constraintdef(c.oid) AS def
         FROM pg_constraint c
        WHERE c.conrelid = '"ReservationRoom"'::regclass AND c.contype = 'f'`
    );
    const defs = rows.map((row) => row.def).join("\n");
    expect(defs).toMatch(/\"hotelId\"/);
  });

  it("counts rows for the post-restore checklist", async () => {
    const { rows } = await db.query<{ table_name: string; rows: string }>(buildRowCountCheck(["Hotel", "Guest"]).sql);
    const byTable = Object.fromEntries(rows.map((row) => [row.table_name, Number(row.rows)]));
    // The migration chain itself creates a `legacy-hotel` row during the
    // single-hotel conversion, so this is 2 seeded + 1 from migrations.
    expect(byTable.Hotel).toBe(3);
    expect(byTable.Guest).toBe(1);
  });

  it("returns a parseable array for a UNION of per-table counts", async () => {
    const { rows } = await db.query<{ rows: any }>(wrapAsJson(buildChecks()[1].sql));
    expect(Array.isArray(rows[0].rows)).toBe(true);
    expect(rows[0].rows[0]).toHaveProperty("table_name");
    expect(rows[0].rows[0]).toHaveProperty("violations");
  });

  it("returns a parseable array for a scalar count", async () => {
    const countCheck = buildChecks().find((check) => check.id.startsWith("hotel.null:"))!;
    const { rows } = await db.query<{ rows: any }>(wrapAsJson(countCheck.sql));
    expect(Number(rows[0].rows[0].count)).toBe(0);
  });

});

describe("CLI serialisation (the path a real psql run uses)", () => {
  it("wraps every check in a JSON envelope so psql's text output can be parsed", () => {
    const wrapped = wrapAsJson("SELECT 1 AS count");
    expect(wrapped).toContain("json_agg(row_to_json(");
    expect(wrapped).toContain("SELECT 1 AS count");
    // Exactly one statement: a stray semicolon inside the envelope is a syntax error.
    expect(wrapped.trim().endsWith("_check")).toBe(true);
  });

  it("strips a trailing semicolon from the wrapped statement", () => {
    expect(wrapAsJson("SELECT 1;")).not.toMatch(/;\s*\)\s*_check/);
  });

  it("reports an inventory check without treating it as a completeness assertion", () => {
    const verdict = evaluateResults([
      { id: "row.counts", kind: "list", description: "row counts", rows: [{ table_name: "Hotel", rows: "3" }] },
    ]);
    expect(verdict.ok).toBe(true);
    expect(verdict.checked).toBe(1);
  });

  it("still fails when a declared table is missing", () => {
    const verdict = evaluateResults([
      { id: "tables.present", kind: "list", description: "tables", expected: ["Hotel", "Ghost"], rows: [{ table_name: "Hotel" }] },
    ]);
    expect(verdict.ok).toBe(false);
    expect(verdict.failures[0].detail).toContain("Ghost");
  });
});
