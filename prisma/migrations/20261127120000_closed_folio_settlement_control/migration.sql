-- Closed-folio debt settlement is a new positive completed payment, not a
-- reversal. Serialize payment writes with folio closure and with one another;
-- old history is neither rewritten nor retrospectively declared authorized.
-- Audits are inserted first in the same transaction by the updated application.
-- These checks establish matching evidence, not authenticated database actors:
-- a writer able to forge audit rows can still impersonate an active manager.
CREATE FUNCTION "guard_closed_folio_payment"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE closed boolean; due numeric; paid numeric; total_audits integer; matching_audits integer;
BEGIN
  SELECT "isClosed" INTO closed FROM "Folio" WHERE id=NEW."folioId" AND "hotelId"=NEW."hotelId" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment folio not found for hotel' USING ERRCODE='23503'; END IF;
  IF NOT closed THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.status::text <> 'COMPLETED' AND NEW.status::text = 'COMPLETED' THEN
      RAISE EXCEPTION 'Closed folio payments must be newly inserted' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  -- Reversals have separate validation and deferred audit constraints.
  IF NEW."reversalOfId" IS NOT NULL THEN RETURN NEW; END IF;
  IF NEW.status::text <> 'COMPLETED' OR NEW.amount <= 0 OR NEW.amount='NaN'::numeric OR
     NOT EXISTS (SELECT 1 FROM "HotelMembership" m WHERE m."hotelId"=NEW."hotelId" AND m."userId"=NEW."cashierId"
       AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')) OR
     NOT EXISTS (SELECT 1 FROM "PaymentMethod" pm WHERE pm.id=NEW."paymentMethodId" AND pm."hotelId"=NEW."hotelId" AND pm."isActive") THEN
    RAISE EXCEPTION 'Invalid closed folio settlement' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(sum(total),0) INTO due FROM "FolioItem" WHERE "folioId"=NEW."folioId";
  SELECT COALESCE(sum(amount),0) INTO paid FROM "Payment" WHERE "folioId"=NEW."folioId" AND "hotelId"=NEW."hotelId" AND status::text='COMPLETED';
  IF due='NaN'::numeric OR paid='NaN'::numeric OR due-paid <= 0 OR NEW.amount > due-paid THEN
    RAISE EXCEPTION 'Closed folio settlement exceeds outstanding balance' USING ERRCODE='23514';
  END IF;
  SELECT count(*), count(*) FILTER (WHERE a."hotelId"=NEW."hotelId" AND a."userId"=NEW."cashierId"
    AND a.metadata->>'folioId'=NEW."folioId" AND a.metadata->>'amount'=NEW.amount::text
    AND a.metadata->>'reference' IS NOT DISTINCT FROM NEW.reference
    AND char_length(btrim(a.metadata->>'reason')) BETWEEN 5 AND 2000
    AND a.metadata->>'balanceBefore'=(due-paid)::text
    AND a.metadata->>'balanceAfter'=(due-paid-NEW.amount)::text)
    INTO total_audits, matching_audits FROM "AuditLog" a
    WHERE a.action='CLOSED_FOLIO_DEBT_PAYMENT_RECORDED' AND a.entity='Payment' AND a."entityId"=NEW.id;
  IF total_audits<>1 OR matching_audits<>1 THEN
    RAISE EXCEPTION 'Closed folio settlement audit missing or inconsistent' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Payment_closed_folio_guard" BEFORE INSERT OR UPDATE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION "guard_closed_folio_payment"();
