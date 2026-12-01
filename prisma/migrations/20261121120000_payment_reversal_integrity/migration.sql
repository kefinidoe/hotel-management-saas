-- New reversal writes must preserve their original and carry matching audit
-- evidence. Historical rows are not rewritten; invalid existing relationships
-- abort this migration for investigation. Database owners can disable triggers;
-- the application must still authenticate the actor and enforce entitlements.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "Payment" r LEFT JOIN "Payment" p ON p.id=r."reversalOfId" AND p."hotelId"=r."hotelId"
    WHERE r."reversalOfId" IS NOT NULL AND (
      p.id IS NULL OR p."reversalOfId" IS NOT NULL OR p.status::text <> 'COMPLETED'
      OR p.amount <= 0 OR p.amount = 'NaN'::numeric OR r.amount = 'NaN'::numeric
      OR r.status::text <> 'COMPLETED' OR r."folioId" IS DISTINCT FROM p."folioId"
      OR r."paymentMethodId" IS DISTINCT FROM p."paymentMethodId"
      OR r.amount IS DISTINCT FROM -p.amount OR r.reference IS NOT NULL
      OR r."reversalReason" IS NULL OR char_length(btrim(r."reversalReason")) NOT BETWEEN 5 AND 2000
    )
  ) THEN RAISE EXCEPTION 'Existing payment reversals require investigation' USING ERRCODE='23514'; END IF;
END $$;

-- Completed financial identity is immutable even when a reversal has not yet
-- appeared. This avoids a race in which an original changes while another
-- transaction inserts a reversal. Non-financial metadata remains editable.
CREATE FUNCTION "protect_completed_payment_financial_identity"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status::text = 'COMPLETED' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'Completed payments cannot be deleted' USING ERRCODE='23514';
    END IF;
    IF ROW(NEW.id, NEW."hotelId", NEW."folioId", NEW."paymentMethodId", NEW.amount, NEW.reference,
           NEW."reversalOfId", NEW."reversalReason", NEW.status, NEW."cashierId", NEW."idempotencyKey", NEW."requestFingerprint")
       IS DISTINCT FROM
       ROW(OLD.id, OLD."hotelId", OLD."folioId", OLD."paymentMethodId", OLD.amount, OLD.reference,
           OLD."reversalOfId", OLD."reversalReason", OLD.status, OLD."cashierId", OLD."idempotencyKey", OLD."requestFingerprint") THEN
      RAISE EXCEPTION 'Completed payment financial identity is immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER "Payment_completed_identity_immutable" BEFORE UPDATE OR DELETE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION "protect_completed_payment_financial_identity"();

CREATE FUNCTION "validate_new_payment_reversal"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original "Payment"%ROWTYPE;
BEGIN
  IF NEW."reversalOfId" IS NULL THEN RETURN NEW; END IF;
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Reversals must be inserted as new records' USING ERRCODE='23514'; END IF;
  SELECT * INTO original FROM "Payment" WHERE id=NEW."reversalOfId" AND "hotelId"=NEW."hotelId" FOR UPDATE;
  IF NOT FOUND OR original."reversalOfId" IS NOT NULL OR original.status::text <> 'COMPLETED'
     OR original.amount <= 0 OR original.amount = 'NaN'::numeric
     OR NEW.status::text <> 'COMPLETED' OR NEW."folioId" IS DISTINCT FROM original."folioId"
     OR NEW."paymentMethodId" IS DISTINCT FROM original."paymentMethodId"
     OR NEW.amount IS DISTINCT FROM -original.amount OR NEW.reference IS NOT NULL
     OR NEW."reversalReason" IS NULL OR char_length(btrim(NEW."reversalReason")) NOT BETWEEN 5 AND 2000
     OR NOT EXISTS (SELECT 1 FROM "HotelMembership" m WHERE m."userId"=NEW."cashierId" AND m."hotelId"=NEW."hotelId"
         AND m.status::text='ACTIVE' AND m.role::text IN ('HOTEL_OWNER','HOTEL_ADMIN','MANAGER')) THEN
    RAISE EXCEPTION 'Invalid payment reversal' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Payment_reversal_validate" BEFORE INSERT OR UPDATE ON "Payment"
FOR EACH ROW EXECUTE FUNCTION "validate_new_payment_reversal"();

-- The route inserts the audit after the payment; defer validation to commit so
-- both must succeed atomically. A database writer can still impersonate an
-- existing user or forge audit rows unless runtime grants prevent that.
CREATE FUNCTION "require_payment_reversal_audit"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total_count integer; matching_count integer;
BEGIN
  IF NEW."reversalOfId" IS NULL THEN RETURN NULL; END IF;
  SELECT count(*), count(*) FILTER (WHERE a."hotelId"=NEW."hotelId" AND a."userId"=NEW."cashierId"
    AND a.metadata->>'originalPaymentId'=NEW."reversalOfId" AND a.metadata->>'folioId'=NEW."folioId"
    AND a.metadata->>'reason'=NEW."reversalReason" AND a.metadata->>'amount'=NEW.amount::text)
    INTO total_count, matching_count FROM "AuditLog" a
    WHERE a.action='PAYMENT_REVERSED' AND a.entity='Payment' AND a."entityId"=NEW.id;
  IF total_count <> 1 OR matching_count <> 1 THEN RAISE EXCEPTION 'Payment reversal audit missing or inconsistent' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "Payment_reversal_requires_audit" AFTER INSERT ON "Payment"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "require_payment_reversal_audit"();
