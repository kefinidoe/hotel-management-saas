-- A closed folio and its pre-existing item values are historical financial
-- evidence. Corrections insert new postings; they do not edit old entries.
-- This does not by itself authorize or validate all new item insertions.
CREATE FUNCTION "protect_closed_folio_identity"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."isClosed" THEN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Closed folios cannot be deleted' USING ERRCODE='23514'; END IF;
    IF NEW."isClosed" IS DISTINCT FROM true OR ROW(NEW.id, NEW."hotelId", NEW."guestId", NEW."reservationId")
       IS DISTINCT FROM ROW(OLD.id, OLD."hotelId", OLD."guestId", OLD."reservationId") THEN
      RAISE EXCEPTION 'Closed folio financial identity is immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER "Folio_closed_identity_immutable" BEFORE UPDATE OR DELETE ON "Folio"
FOR EACH ROW EXECUTE FUNCTION "protect_closed_folio_identity"();

-- Lock both parents in deterministic order: checkout cannot close a folio in
-- parallel while an existing item is being modified. PostgreSQL aborts a
-- deadlock/serialization conflict rather than silently allowing both writes.
CREATE FUNCTION "protect_closed_folio_items"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target text; folio_row record;
BEGIN
  target := CASE WHEN TG_OP='UPDATE' THEN NEW."folioId" ELSE OLD."folioId" END;
  FOR folio_row IN SELECT id,"isClosed" FROM "Folio" WHERE id IN (OLD."folioId",target) ORDER BY id FOR SHARE LOOP
    IF folio_row."isClosed" THEN RAISE EXCEPTION 'Closed folio items cannot be changed' USING ERRCODE='23514'; END IF;
  END LOOP;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER "FolioItem_closed_immutable" BEFORE UPDATE OR DELETE ON "FolioItem"
FOR EACH ROW EXECUTE FUNCTION "protect_closed_folio_items"();
