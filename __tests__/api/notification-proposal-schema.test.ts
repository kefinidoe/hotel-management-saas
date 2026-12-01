import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Executes the exact draft on a minimal local fixture, not as an approved migration.
describe("notification receipt schema proposal", () => {
  it("enforces tenant-linked membership, uniqueness and cascade on the draft SQL", async () => {
    const db = new PGlite();
    try {
      await db.exec(`CREATE TABLE "Notification" (id text PRIMARY KEY, "hotelId" text NOT NULL);
        CREATE TABLE "HotelMembership" ("userId" text NOT NULL, "hotelId" text NOT NULL, UNIQUE ("userId", "hotelId"));
        INSERT INTO "Notification" VALUES ('n1','a'),('n2','b');
        INSERT INTO "HotelMembership" VALUES ('u1','a'),('u2','a'),('u3','b');`);
      await db.exec(readFileSync("proposals/notification-receipts/001-receipts.proposal.sql", "utf8"));
      await db.exec(`INSERT INTO "NotificationReceipt" ("notificationId","hotelId","userId") VALUES ('n1','a','u1'),('n1','a','u2');`);
      await expect(db.exec(`INSERT INTO "NotificationReceipt" ("notificationId","hotelId","userId") VALUES ('n1','a','u1')`)).rejects.toThrow();
      await expect(db.exec(`INSERT INTO "NotificationReceipt" ("notificationId","hotelId","userId") VALUES ('n1','a','u3')`)).rejects.toThrow();
      await expect(db.exec(`INSERT INTO "NotificationReceipt" ("notificationId","hotelId","userId") VALUES ('n1','b','u3')`)).rejects.toThrow();
      await db.exec(`DELETE FROM "HotelMembership" WHERE "userId"='u1' AND "hotelId"='a'`);
      expect((await db.query('SELECT "userId" FROM "NotificationReceipt"')).rows).toEqual([{ userId: "u2" }]);
      await db.exec(`DELETE FROM "Notification" WHERE id='n1'`);
      expect((await db.query('SELECT * FROM "NotificationReceipt"')).rows).toHaveLength(0);
    } finally { await db.close(); }
  }, 30000);
});
