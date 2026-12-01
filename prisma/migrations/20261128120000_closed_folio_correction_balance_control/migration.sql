-- Corrections and settlements must share the same per-folio lock and balance
-- boundary even when a writer bypasses the application's advisory lock.
-- The lexically early trigger acquires the parent before the existing mode,
-- source and capacity triggers. Existing history is never rewritten.
CREATE FUNCTION "guard_closed_folio_correction_balance"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE closed boolean; due numeric; paid numeric; balance numeric;
BEGIN
  -- A no-op UPDATE creates a row version. A row lock alone is insufficient at
  -- REPEATABLE READ: a waiter could retain a stale balance snapshot and commit.
  UPDATE "Folio" SET "updatedAt"="updatedAt" WHERE id=NEW."folioId" AND "hotelId"=NEW."hotelId" RETURNING "isClosed" INTO closed;
  IF NOT FOUND OR closed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Correction requires a closed folio in the same hotel' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(sum(total),0) INTO due FROM "FolioItem" WHERE "folioId"=NEW."folioId";
  SELECT COALESCE(sum(amount),0) INTO paid FROM "Payment" WHERE "folioId"=NEW."folioId" AND "hotelId"=NEW."hotelId" AND status::text='COMPLETED';
  balance := due-paid;
  IF balance='NaN'::numeric OR NEW.amount='NaN'::numeric OR
     NOT ((balance>0 AND NEW.amount<0 AND -NEW.amount<=balance) OR
          (balance<0 AND NEW.amount>0 AND NEW.amount<=-balance)) THEN
    RAISE EXCEPTION 'Correction exceeds the current debt or credit' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "FolioAdjustment_00_guard_balance" BEFORE INSERT ON "FolioAdjustment"
FOR EACH ROW EXECUTE FUNCTION "guard_closed_folio_correction_balance"();

-- Apply the same versioned parent write before all payment insert/update
-- triggers, so repeatable-read transactions cannot use a stale folio snapshot.
-- An incompatible writer receives a serialization error and must retry.
CREATE FUNCTION "serialize_folio_payment_balance"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Folio" SET "updatedAt"="updatedAt" WHERE id=NEW."folioId" AND "hotelId"=NEW."hotelId";
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment folio not found for hotel' USING ERRCODE='23503'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Payment_00_serialize_balance" BEFORE INSERT OR UPDATE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION "serialize_folio_payment_balance"();
