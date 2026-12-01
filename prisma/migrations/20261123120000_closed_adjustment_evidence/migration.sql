-- Validate correction evidence without rewriting historical records. The actor
-- column alone does not authenticate a database session; runtime privileges and
-- the application remain responsible for identity and entitlement enforcement.
CREATE FUNCTION "validate_closed_adjustment_evidence"(adjustment_id text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE a "FolioAdjustment"%ROWTYPE; source "FolioItem"%ROWTYPE; posting "FolioItem"%ROWTYPE;
        closed boolean; audit_count integer; matched_count integer; direction text;
BEGIN
  SELECT * INTO a FROM "FolioAdjustment" WHERE id=adjustment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Correction evidence missing' USING ERRCODE='23514'; END IF;
  SELECT "isClosed" INTO closed FROM "Folio" WHERE id=a."folioId" AND "hotelId"=a."hotelId";
  SELECT * INTO source FROM "FolioItem" WHERE id=a."sourceItemId" AND "folioId"=a."folioId";
  SELECT * INTO posting FROM "FolioItem" WHERE id=a."postingItemId" AND "folioId"=a."folioId";
  direction := CASE WHEN a.amount < 0 THEN 'REDUCE_DEBT' ELSE 'REDUCE_CREDIT' END;
  IF closed IS DISTINCT FROM true OR source.id IS NULL OR posting.id IS NULL
     OR a.amount=0 OR a.amount='NaN'::numeric OR source.total='NaN'::numeric
     OR source.total=0 OR (source.total>0)=(a.amount>0) OR abs(a.amount)>abs(source.total)
     OR (SELECT COALESCE(sum(abs(x.amount)),0) FROM "FolioAdjustment" x WHERE x."hotelId"=a."hotelId" AND x."folioId"=a."folioId" AND x."sourceItemId"=a."sourceItemId") > abs(source.total)
     OR EXISTS (SELECT 1 FROM "FolioAdjustment" previous WHERE previous."postingItemId"=a."sourceItemId")
     OR posting.total IS DISTINCT FROM a.amount OR posting.quantity <> 1
     OR posting."unitPrice" IS DISTINCT FROM abs(a.amount) OR posting."taxRate" <> 0
     OR posting.type::text <> (CASE WHEN a.amount<0 THEN 'DISCOUNT' ELSE 'OTHER_SERVICE' END)
     OR posting.description IS DISTINCT FROM ('Closed folio correction: ' || a.reason) THEN
    RAISE EXCEPTION 'Correction source or posting is inconsistent' USING ERRCODE='23514';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE l."hotelId"=a."hotelId" AND l."userId"=a."actorId"
    AND l.metadata->>'folioId'=a."folioId" AND l.metadata->>'sourceItemId'=a."sourceItemId"
    AND l.metadata->>'postingItemId'=a."postingItemId" AND l.metadata->>'direction'=direction
    AND l.metadata->>'amount'=a.amount::text AND l.metadata->>'reason'=a.reason
    AND (l.metadata->>'balanceBefore') ~ '^-?[0-9]+[.][0-9]{2}$'
    AND (l.metadata->>'balanceAfter') ~ '^-?[0-9]+[.][0-9]{2}$'
    AND (l.metadata->>'balanceBefore')::numeric + a.amount = (l.metadata->>'balanceAfter')::numeric)
    INTO audit_count, matched_count FROM "AuditLog" l
    WHERE l.action='CLOSED_FOLIO_ADJUSTED' AND l.entity='FolioAdjustment' AND l."entityId"=a.id;
  IF audit_count <> 1 OR matched_count <> 1 THEN RAISE EXCEPTION 'Correction audit missing or inconsistent' USING ERRCODE='23514'; END IF;
END $$;

DO $$ DECLARE row_record record; BEGIN
  FOR row_record IN SELECT id FROM "FolioAdjustment" LOOP
    PERFORM "validate_closed_adjustment_evidence"(row_record.id);
  END LOOP;
END $$;

CREATE FUNCTION "require_new_correction_manager"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "HotelMembership" m WHERE m."userId"=NEW."actorId" AND m."hotelId"=NEW."hotelId"
    AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')) THEN
    RAISE EXCEPTION 'Correction actor is not active management' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "FolioAdjustment_require_manager" BEFORE INSERT ON "FolioAdjustment"
FOR EACH ROW EXECUTE FUNCTION "require_new_correction_manager"();
CREATE FUNCTION "require_closed_adjustment_evidence"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM "validate_closed_adjustment_evidence"(NEW.id); RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER "FolioAdjustment_requires_evidence" AFTER INSERT ON "FolioAdjustment"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "require_closed_adjustment_evidence"();
