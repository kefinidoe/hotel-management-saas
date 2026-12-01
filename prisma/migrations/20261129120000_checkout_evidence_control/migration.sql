-- New checkouts require closed, non-credit folios and a matching, atomic audit.
-- Existing checked-out stays are not rewritten or retrospectively approved.
-- Membership and audit fields do not authenticate a shared database writer.
CREATE FUNCTION "protect_checked_out_reservation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.status::text='CHECKED_OUT' THEN RAISE EXCEPTION 'A new reservation cannot start checked out' USING ERRCODE='23514'; END IF;
    RETURN NEW;
  END IF;
  IF OLD.status::text='CHECKED_OUT' THEN
    IF TG_OP='DELETE' OR NEW.status::text <> 'CHECKED_OUT' OR
      ROW(NEW.id,NEW."hotelId",NEW."guestId") IS DISTINCT FROM ROW(OLD.id,OLD."hotelId",OLD."guestId") THEN
      RAISE EXCEPTION 'Checked-out reservation identity is immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER "Reservation_checked_out_immutable" BEFORE INSERT OR UPDATE OR DELETE ON "Reservation"
FOR EACH ROW EXECUTE FUNCTION "protect_checked_out_reservation"();

CREATE FUNCTION "require_checkout_financial_evidence"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a "AuditLog"%ROWTYPE; f record; e jsonb; entry jsonb; count_audits integer; count_entries integer;
  total_balance numeric := 0; folio_count integer := 0; review_balance numeric; action_expected text; actor_role text;
BEGIN
  IF OLD.status::text = 'CHECKED_OUT' OR NEW.status::text <> 'CHECKED_OUT' THEN RETURN NULL; END IF;
  IF OLD.status::text <> 'CHECKED_IN' THEN RAISE EXCEPTION 'Checkout requires a checked-in stay' USING ERRCODE='23514'; END IF;
  SELECT count(*) INTO count_audits FROM "AuditLog" WHERE entity='Reservation' AND "entityId"=NEW.id AND action IN ('CHECK_OUT','CHECK_OUT_WITH_BALANCE');
  IF count_audits<>1 THEN RAISE EXCEPTION 'Checkout audit missing or duplicated' USING ERRCODE='23514'; END IF;
  SELECT * INTO a FROM "AuditLog" WHERE entity='Reservation' AND "entityId"=NEW.id AND action IN ('CHECK_OUT','CHECK_OUT_WITH_BALANCE');
  IF a."hotelId" IS DISTINCT FROM NEW."hotelId" OR a."userId" IS NULL OR a.metadata->>'acknowledgedBy' IS DISTINCT FROM a."userId"
    OR jsonb_typeof(a.metadata->'folioBalances') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Checkout audit identity or folio evidence invalid' USING ERRCODE='23514';
  END IF;
  SELECT m.role::text INTO actor_role FROM "HotelMembership" m WHERE m."hotelId"=NEW."hotelId" AND m."userId"=a."userId" AND m.status::text='ACTIVE';
  IF actor_role IS NULL OR actor_role NOT IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER','RECEPTIONIST') THEN
    RAISE EXCEPTION 'Checkout actor is not active front desk staff' USING ERRCODE='23514';
  END IF;
  FOR f IN SELECT id,"isClosed" FROM "Folio" WHERE "reservationId"=NEW.id AND "hotelId"=NEW."hotelId" ORDER BY id FOR UPDATE LOOP
    folio_count := folio_count+1;
    IF f."isClosed" IS DISTINCT FROM true THEN RAISE EXCEPTION 'Checkout folios must be closed' USING ERRCODE='23514'; END IF;
    SELECT COALESCE(sum(total),0) - (SELECT COALESCE(sum(amount),0) FROM "Payment" WHERE "folioId"=f.id AND "hotelId"=NEW."hotelId" AND status::text='COMPLETED')
      INTO review_balance FROM "FolioItem" WHERE "folioId"=f.id;
    IF review_balance='NaN'::numeric OR review_balance<0 THEN RAISE EXCEPTION 'Checkout folio contains an unsettled credit' USING ERRCODE='23514'; END IF;
    total_balance := total_balance + review_balance;
    SELECT count(*) INTO count_entries FROM jsonb_array_elements(a.metadata->'folioBalances') j WHERE j->>'folioId'=f.id;
    IF count_entries<>1 THEN RAISE EXCEPTION 'Checkout folio evidence missing or duplicated' USING ERRCODE='23514'; END IF;
    SELECT j INTO entry FROM jsonb_array_elements(a.metadata->'folioBalances') j WHERE j->>'folioId'=f.id;
    IF jsonb_typeof(entry->'wasClosed') IS DISTINCT FROM 'boolean' OR (entry->>'balance') IS NULL OR
       (entry->>'balance') !~ '^-?[0-9]+[.][0-9]{2}$' THEN RAISE EXCEPTION 'Checkout balance evidence invalid' USING ERRCODE='23514'; END IF;
    IF (entry->>'balance')::numeric IS DISTINCT FROM review_balance OR ((entry->>'wasClosed')::boolean AND review_balance<>0) THEN
      RAISE EXCEPTION 'Checkout balance evidence changed' USING ERRCODE='23514'; END IF;
  END LOOP;
  IF folio_count=0 OR jsonb_array_length(a.metadata->'folioBalances')<>folio_count OR
    EXISTS (SELECT 1 FROM "Folio" WHERE "reservationId"=NEW.id AND "hotelId" IS DISTINCT FROM NEW."hotelId") THEN
    RAISE EXCEPTION 'Checkout folio set is inconsistent' USING ERRCODE='23514'; END IF;
  action_expected := CASE WHEN total_balance>0 THEN 'CHECK_OUT_WITH_BALANCE' ELSE 'CHECK_OUT' END;
  e := a.metadata;
  IF jsonb_typeof(e->'balance') IS DISTINCT FROM 'number' OR a.action IS DISTINCT FROM action_expected OR
     (e->>'balance')::numeric IS DISTINCT FROM total_balance THEN
    RAISE EXCEPTION 'Checkout audit total does not match' USING ERRCODE='23514'; END IF;
  IF total_balance>0 AND (actor_role NOT IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER') OR
      (e->>'overrideReason') IS NULL OR char_length(btrim(e->>'overrideReason')) NOT BETWEEN 5 AND 2000) THEN
    RAISE EXCEPTION 'Unpaid checkout requires a manager and reason' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "Reservation_checkout_requires_evidence" AFTER UPDATE ON "Reservation"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "require_checkout_financial_evidence"();

-- Prevent additional/reassigned folios from bypassing a completed checkout.
-- A parent row version also forces stale repeatable-read writers to retry.
CREATE FUNCTION "guard_checked_out_folio_association"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE stay_status text;
BEGIN
  IF TG_OP='UPDATE' AND ROW(NEW."reservationId",NEW."hotelId") IS NOT DISTINCT FROM ROW(OLD."reservationId",OLD."hotelId") THEN RETURN NEW; END IF;
  IF NEW."reservationId" IS NULL THEN RETURN NEW; END IF;
  UPDATE "Reservation" SET "updatedAt"="updatedAt" WHERE id=NEW."reservationId" AND "hotelId"=NEW."hotelId" RETURNING status::text INTO stay_status;
  IF NOT FOUND THEN RAISE EXCEPTION 'Folio reservation not found for hotel' USING ERRCODE='23503'; END IF;
  IF stay_status='CHECKED_OUT' THEN RAISE EXCEPTION 'Cannot attach a folio to a checked-out stay' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Folio_checked_out_association_guard" BEFORE INSERT OR UPDATE ON "Folio"
FOR EACH ROW EXECUTE FUNCTION "guard_checked_out_folio_association"();
