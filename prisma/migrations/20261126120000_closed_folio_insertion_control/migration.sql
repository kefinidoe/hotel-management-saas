-- Correction identity is reserved before its posting is inserted. Defer the
-- posting FK until transaction commit; the evidence constraint still requires
-- the posting and its audit to be present and consistent at commit.
ALTER TABLE "FolioAdjustment" DROP CONSTRAINT "FolioAdjustment_postingItemId_folioId_fkey";
ALTER TABLE "FolioAdjustment" ADD CONSTRAINT "FolioAdjustment_postingItemId_folioId_fkey"
  FOREIGN KEY ("postingItemId", "folioId") REFERENCES "FolioItem" (id, "folioId")
  ON DELETE RESTRICT ON UPDATE RESTRICT DEFERRABLE INITIALLY DEFERRED;

-- Serialize new item insertion with folio closure. Closed folios may receive
-- only an already-reserved correction posting; the deferred evidence and FK
-- checks force the entire correction to succeed or roll back together.
CREATE FUNCTION "guard_closed_folio_item_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE closed boolean;
BEGIN
  SELECT "isClosed" INTO closed FROM "Folio" WHERE id=NEW."folioId" FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Folio not found' USING ERRCODE='23503'; END IF;
  IF closed AND NOT EXISTS (SELECT 1 FROM "FolioAdjustment" a WHERE a."folioId"=NEW."folioId" AND a."postingItemId"=NEW.id) THEN
    RAISE EXCEPTION 'A closed folio accepts only an authorized correction posting' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "FolioItem_closed_insert_guard" BEFORE INSERT ON "FolioItem"
FOR EACH ROW EXECUTE FUNCTION "guard_closed_folio_item_insert"();
