import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const migration = readFileSync("prisma/migrations/20261118120000_closed_folio_corrections/migration.sql", "utf8");
let db: PGlite;
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE TABLE "User" (id text PRIMARY KEY);
    CREATE TABLE "Folio" (id text PRIMARY KEY, "hotelId" text NOT NULL, UNIQUE(id, "hotelId"));
    CREATE TABLE "FolioItem" (id text PRIMARY KEY, "folioId" text NOT NULL REFERENCES "Folio"(id), total numeric(10,2) NOT NULL);
    INSERT INTO "User" VALUES ('manager');
    INSERT INTO "Folio" VALUES ('folio-a', 'hotel-a'), ('folio-b', 'hotel-b');
    INSERT INTO "FolioItem" VALUES ('source', 'folio-a', 100), ('posting', 'folio-a', -10), ('foreign-source', 'folio-b', 50);
  `);
  await db.exec(migration);
});
afterEach(async () => { await db.close(); });
const insert = (id: string, hotel = "hotel-a", source = "source", posting = "posting", amount = "-10") => `INSERT INTO "FolioAdjustment" (id,"hotelId","folioId","sourceItemId","postingItemId",amount,reason,"actorId","idempotencyKey","requestFingerprint") VALUES ('${id}','${hotel}','folio-a','${source}','${posting}','${amount}','Correction reason','manager','unique-${id}','${"a".repeat(64)}')`;

describe("closed folio correction installed migration", () => {
  it("enforces tenant and folio associations and finite nonzero amounts", async () => {
    await expect(db.exec(insert("cross-tenant", "hotel-b"))).rejects.toMatchObject({ code: "23503" });
    await expect(db.exec(insert("cross-folio", "hotel-a", "foreign-source"))).rejects.toMatchObject({ code: "23503" });
    await expect(db.exec(insert("nan", "hotel-a", "source", "posting", "NaN"))).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(insert("zero", "hotel-a", "source", "posting", "0"))).rejects.toMatchObject({ code: "23514" });
    await db.exec(insert("valid"));
    await expect(db.exec(insert("duplicate-posting"))).rejects.toMatchObject({ code: "23505" });
  });
  it("preserves adjustment rows and their referenced entries", async () => {
    await db.exec(insert("valid"));
    await expect(db.exec(`UPDATE "FolioAdjustment" SET reason='Changed reason' WHERE id='valid'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`DELETE FROM "FolioAdjustment" WHERE id='valid'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`UPDATE "FolioItem" SET total=1 WHERE id='source'`)).rejects.toMatchObject({ code: "23514" });
    await expect(db.exec(`DELETE FROM "FolioItem" WHERE id='posting'`)).rejects.toMatchObject({ code: "23514" });
    const result = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM "FolioAdjustment"`);
    expect(result.rows[0].n).toBe(1);
  });
});
