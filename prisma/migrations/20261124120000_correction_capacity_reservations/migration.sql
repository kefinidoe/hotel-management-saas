-- Materialize per-source correction capacity. The unique row's atomic UPDATE
-- arbitrates concurrent corrections; a read-only aggregate in a deferred
-- trigger alone is insufficient at READ COMMITTED.
CREATE TABLE "FolioCorrectionCapacity" (
  "hotelId" text NOT NULL,
  "folioId" text NOT NULL,
  "sourceItemId" text NOT NULL,
  capacity decimal(10,2) NOT NULL CHECK (capacity > 0 AND capacity <> 'NaN'::numeric),
  used decimal(10,2) NOT NULL CHECK (used >= 0 AND used <= capacity AND used <> 'NaN'::numeric),
  PRIMARY KEY ("hotelId", "folioId", "sourceItemId"),
  FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio" (id, "hotelId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("sourceItemId", "folioId") REFERENCES "FolioItem" (id, "folioId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
INSERT INTO "FolioCorrectionCapacity" ("hotelId", "folioId", "sourceItemId", capacity, used)
  SELECT a."hotelId", a."folioId", a."sourceItemId", abs(i.total), sum(abs(a.amount))
  FROM "FolioAdjustment" a JOIN "FolioItem" i ON i.id=a."sourceItemId" AND i."folioId"=a."folioId"
  GROUP BY a."hotelId", a."folioId", a."sourceItemId", i.total;

-- A writer can reserve more capacity (which can cause denial of service), but
-- cannot release it or alter its identity. Stronger role separation is needed
-- to prevent arbitrary direct insertion/inflation of this internal table.
CREATE FUNCTION "protect_folio_correction_capacity"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW."hotelId"=OLD."hotelId" AND NEW."folioId"=OLD."folioId"
     AND NEW."sourceItemId"=OLD."sourceItemId" AND NEW.capacity=OLD.capacity AND NEW.used>=OLD.used THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Correction capacity cannot be reduced or removed' USING ERRCODE='23514';
END $$;
CREATE TRIGGER "FolioCorrectionCapacity_immutable" BEFORE UPDATE OR DELETE ON "FolioCorrectionCapacity"
FOR EACH ROW EXECUTE FUNCTION "protect_folio_correction_capacity"();
CREATE TRIGGER "FolioCorrectionCapacity_reject_truncate" BEFORE TRUNCATE ON "FolioCorrectionCapacity"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_folio_correction_capacity"();

CREATE FUNCTION "reserve_folio_correction_capacity"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE source_total numeric; reserved numeric;
BEGIN
  SELECT total INTO source_total FROM "FolioItem" WHERE id=NEW."sourceItemId" AND "folioId"=NEW."folioId" FOR UPDATE;
  IF source_total IS NULL OR source_total='NaN'::numeric OR source_total=0 OR (source_total>0)=(NEW.amount>0) OR abs(NEW.amount)>abs(source_total) THEN
    RAISE EXCEPTION 'Invalid correction source or amount' USING ERRCODE='23514';
  END IF;
  INSERT INTO "FolioCorrectionCapacity" ("hotelId", "folioId", "sourceItemId", capacity, used)
    VALUES (NEW."hotelId", NEW."folioId", NEW."sourceItemId", abs(source_total), abs(NEW.amount))
    ON CONFLICT ("hotelId", "folioId", "sourceItemId") DO UPDATE
      SET used="FolioCorrectionCapacity".used + EXCLUDED.used
      WHERE "FolioCorrectionCapacity".capacity=EXCLUDED.capacity
        AND "FolioCorrectionCapacity".used + EXCLUDED.used <= "FolioCorrectionCapacity".capacity
    RETURNING used INTO reserved;
  IF reserved IS NULL THEN RAISE EXCEPTION 'Correction exceeds remaining source capacity' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "FolioAdjustment_reserve_capacity" BEFORE INSERT ON "FolioAdjustment"
FOR EACH ROW EXECUTE FUNCTION "reserve_folio_correction_capacity"();
