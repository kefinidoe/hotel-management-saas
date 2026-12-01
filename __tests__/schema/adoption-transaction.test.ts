// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { buildAdoptionPlan, buildFeatureQuery, CHECKPOINTS, PRISMA_LEDGER_DDL, readMigrations } from "../../scripts/migration-ledger.mjs";
import { buildBaselineScript } from "../../scripts/migrate-adopt.mjs";

describe("adoption baseline transaction", () => {
  it("rejects a changed ledger without baseline writes, and accepts the unchanged ledger", async () => {
    const db = new PGlite();
    try {
      const migrations = readMigrations();
      for (const m of migrations.slice(0, 11)) await db.exec(readFileSync(m.sqlPath, "utf8"));
      await db.exec(PRISMA_LEDGER_DDL);
      const features = JSON.parse((await db.query<{ features: string }>(buildFeatureQuery())).rows[0].features);
      const plan = buildAdoptionPlan({ migrations, features, ledgerRows: [] });
      expect(plan.problems).toEqual([]);
      if (!plan.checkpoint) throw new Error("Expected a checkpoint");
      const checkpoint = CHECKPOINTS.find((c) => c.id === plan.checkpoint!.id)!;
      const script = buildBaselineScript({ baseline: plan.baseline, migrations, checkpoint, approvedBy: "test", ledgerRows: [], features });
      await db.query('INSERT INTO public."_prisma_migrations" (id,checksum,migration_name) VALUES ($1,$2,$3)', ["race", "a".repeat(64), "unexpected"]);
      await expect(db.exec(script)).rejects.toThrow("Migration ledger changed since planning");
      await db.exec("ROLLBACK");
      expect((await db.query<{ count: string }>('SELECT count(*)::text AS count FROM public."_prisma_migrations"')).rows[0].count).toBe("1");
      await db.exec('DELETE FROM public."_prisma_migrations"');
      await db.exec('ALTER TABLE public."Guest" DROP COLUMN "isArchived"');
      await expect(db.exec(script)).rejects.toThrow("Schema feature snapshot changed since planning");
      await db.exec("ROLLBACK");
      expect((await db.query<{ count: string }>('SELECT count(*)::text AS count FROM public."_prisma_migrations"')).rows[0].count).toBe("0");
      await db.exec('ALTER TABLE public."Guest" ADD COLUMN "isArchived" BOOLEAN NOT NULL DEFAULT false');
      await db.exec(script);
      expect((await db.query<{ count: string }>('SELECT count(*)::text AS count FROM public."_prisma_migrations"')).rows[0].count).toBe("11");
    } finally { await db.close(); }
  }, 60000);
});
