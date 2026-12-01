-- LOCAL RESEARCH ONLY. Not a migration, not deployed, not complete financial
-- authorization. Must be installed by a dedicated owner inaccessible to the
-- runtime login. Provision the key separately; never put it in this file.
-- This prototype expects pgcrypto in public, in a database where untrusted
-- roles cannot CREATE in public. Existing SQL triggers still apply.
CREATE SCHEMA financial_capability_private;
REVOKE ALL ON SCHEMA financial_capability_private FROM PUBLIC;
CREATE TABLE financial_capability_private.key_material (id boolean PRIMARY KEY DEFAULT true CHECK (id), secret bytea NOT NULL CHECK (octet_length(secret) = 32));
REVOKE ALL ON financial_capability_private.key_material FROM PUBLIC;

CREATE FUNCTION financial_capability_private.guard_settlement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE closed boolean; secret_key bytea; expires text; signature text; message text; expected text; audit_reason text; audit_count bigint;
BEGIN
  SELECT f."isClosed" INTO closed FROM public."Folio" f WHERE f.id=NEW."folioId" AND f."hotelId"=NEW."hotelId";
  IF NOT FOUND THEN RAISE EXCEPTION 'Folio missing' USING ERRCODE='23503'; END IF;
  IF NOT closed OR NEW."reversalOfId" IS NOT NULL THEN RETURN NEW; END IF;
  expires := current_setting('app.settlement_expires',true);
  signature := current_setting('app.settlement_signature',true);
  IF expires IS NULL OR expires !~ '^[0-9]{10}$' OR signature IS NULL OR signature !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Signed settlement authorization required' USING ERRCODE='42501';
  END IF;
  IF expires::bigint < floor(extract(epoch FROM clock_timestamp())) OR expires::bigint > floor(extract(epoch FROM clock_timestamp())) + 30 THEN
    RAISE EXCEPTION 'Settlement authorization expired or invalid' USING ERRCODE='42501';
  END IF;
  SELECT k.secret INTO secret_key FROM financial_capability_private.key_material k WHERE id;
  IF secret_key IS NULL THEN RAISE EXCEPTION 'Settlement authorization unavailable' USING ERRCODE='42501'; END IF;
  SELECT count(*), min(a.metadata->>'reason') INTO audit_count, audit_reason
  FROM public."AuditLog" a WHERE a.action='CLOSED_FOLIO_DEBT_PAYMENT_RECORDED' AND a.entity='Payment' AND a."entityId"=NEW.id;
  IF audit_count <> 1 OR audit_reason IS NULL THEN RAISE EXCEPTION 'Settlement authorization evidence missing' USING ERRCODE='42501'; END IF;
  -- Hex encoding prevents delimiters, Unicode or NULL from creating ambiguous claims.
  message := 'settlement-v1|' || expires || '|' ||
    encode(convert_to(NEW.id,'UTF8'),'hex') || '|' || encode(convert_to(NEW."hotelId",'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."cashierId",'UTF8'),'hex') || '|' || encode(convert_to(NEW."folioId",'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."paymentMethodId",'UTF8'),'hex') || '|' || encode(convert_to(NEW.amount::text,'UTF8'),'hex') || '|' ||
    CASE WHEN NEW.reference IS NULL THEN 'N' ELSE 'V' || encode(convert_to(NEW.reference,'UTF8'),'hex') END || '|' ||
    CASE WHEN NEW."idempotencyKey" IS NULL THEN 'N' ELSE 'V' || encode(convert_to(NEW."idempotencyKey",'UTF8'),'hex') END || '|' ||
    CASE WHEN NEW."requestFingerprint" IS NULL THEN 'N' ELSE 'V' || encode(convert_to(NEW."requestFingerprint",'UTF8'),'hex') END || '|' ||
    encode(convert_to(audit_reason,'UTF8'),'hex');
  expected := encode(public.hmac(convert_to(message,'UTF8'),secret_key,'sha256'),'hex');
  IF signature IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Settlement authorization invalid' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION financial_capability_private.guard_settlement() FROM PUBLIC;
CREATE TRIGGER "Payment_01_signed_settlement_prototype" BEFORE INSERT ON public."Payment"
FOR EACH ROW EXECUTE FUNCTION financial_capability_private.guard_settlement();
