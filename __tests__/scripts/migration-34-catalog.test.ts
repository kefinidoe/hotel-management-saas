import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { compareMigration34Catalog } from "@/scripts/migration-34-catalog-check.mjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
const sql = readFileSync("scripts/sql/migration-34-catalog.READONLY.sql", "utf8");
const migration = readFileSync("prisma/migrations/20261117120000_subscription_lifecycle_and_invoices/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => { db = new PGlite(); });
afterEach(async () => { await db.close(); });
async function snapshot(): Promise<any> {
  const result = await db.query<{ migration_34_catalog: any }>(sql);
  return result.rows[0].migration_34_catalog;
}
describe("migration 34 read-only catalog snapshot", () => {
  it("reports missing objects without inferring success", async () => {
    const result = await snapshot();
    expect(result.table).toBeNull();
    expect(result.columns).toEqual([]);
    expect(result.constraints).toEqual([]);
    expect(result.indexes).toEqual([]);
    expect(compareMigration34Catalog(result).selectedEffectsMatch).toBe(false);
  });
  it("exposes actual definitions and drift without changing schema", async () => {
    await db.exec(`CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING','ACTIVE','PAST_DUE','SUSPENDED','CANCELLED');
      CREATE TYPE "BillingInterval" AS ENUM ('MONTHLY','YEARLY');
      CREATE TABLE "Hotel" (id text PRIMARY KEY); CREATE TABLE "User" (id text PRIMARY KEY);
      CREATE TABLE "Subscription" (id text PRIMARY KEY);`);
    await db.exec(migration);
    await db.exec("BEGIN READ ONLY");
    const before = await snapshot();
    await db.exec("COMMIT");
    expect(compareMigration34Catalog(before)).toMatchObject({ selectedEffectsMatch: true, problems: [] });
    expect(before.enums.find((e: any) => e.name === "SubscriptionStatus").labels).toEqual(["TRIALING","ACTIVE","PAST_DUE","RESTRICTED","READ_ONLY","SUSPENDED","CANCELLED"]);
    expect(before.columns).toHaveLength(25);
    expect(before.constraints.filter((c: any) => ["p", "f", "c"].includes(c.type))).toHaveLength(5);
    expect(before.indexes).toHaveLength(6);
    expect(before.constraints.find((c: any) => c.name === "SubscriptionInvoice_subscriptionId_fkey").definition).toContain('REFERENCES "Subscription"(id)');
    expect(before.columns.find((c: any) => c.name === "amount").default).not.toBeNull();
    await db.exec('ALTER TABLE "SubscriptionInvoice" ALTER COLUMN amount DROP DEFAULT');
    const drift = await snapshot();
    expect(drift.columns.find((c: any) => c.name === "amount").default).toBeNull();
    expect(compareMigration34Catalog(drift).problems).toContain("column amount differs");
  }, 30000);
});
