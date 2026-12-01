-- LOCAL RESEARCH ONLY: requires settlement-guard.DRAFT.sql's private key table.
-- Not a migration and not production authorization.
CREATE FUNCTION financial_capability_private.guard_checkout() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE secret_key bytea; expires text; signature text; message text; expected text; a public."AuditLog"%ROWTYPE; audit_count bigint; balances text;
BEGIN
  IF OLD.status::text = 'CHECKED_OUT' OR NEW.status::text <> 'CHECKED_OUT' THEN RETURN NULL; END IF;
  expires := current_setting('app.checkout_expires',true);
  signature := current_setting('app.checkout_signature',true);
  IF expires IS NULL OR expires !~ '^[0-9]{10}$' OR signature IS NULL OR signature !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Signed checkout authorization required' USING ERRCODE='42501';
  END IF;
  IF expires::bigint < floor(extract(epoch FROM clock_timestamp())) OR expires::bigint > floor(extract(epoch FROM clock_timestamp())) + 30 THEN
    RAISE EXCEPTION 'Checkout authorization expired or invalid' USING ERRCODE='42501';
  END IF;
  SELECT k.secret INTO secret_key FROM financial_capability_private.key_material k WHERE id;
  IF secret_key IS NULL THEN RAISE EXCEPTION 'Checkout authorization unavailable' USING ERRCODE='42501'; END IF;
  SELECT count(*) INTO audit_count FROM public."AuditLog" WHERE entity='Reservation' AND "entityId"=NEW.id AND action IN ('CHECK_OUT','CHECK_OUT_WITH_BALANCE');
  IF audit_count<>1 THEN RAISE EXCEPTION 'Checkout audit missing' USING ERRCODE='42501'; END IF;
  SELECT * INTO a FROM public."AuditLog" WHERE entity='Reservation' AND "entityId"=NEW.id AND action IN ('CHECK_OUT','CHECK_OUT_WITH_BALANCE');
  IF a."hotelId" IS DISTINCT FROM NEW."hotelId" OR a."userId" IS NULL OR jsonb_typeof(a.metadata->'folioBalances') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Checkout authorization evidence invalid' USING ERRCODE='42501';
  END IF;
  SELECT string_agg(encode(convert_to(j->>'folioId','UTF8'),'hex') || ':' || encode(convert_to(j->>'balance','UTF8'),'hex') || ':' ||
    CASE j->>'wasClosed' WHEN 'true' THEN '1' WHEN 'false' THEN '0' ELSE NULL END, ',' ORDER BY convert_to(j->>'folioId','UTF8'))
    INTO balances FROM jsonb_array_elements(a.metadata->'folioBalances') j;
  IF balances IS NULL THEN RAISE EXCEPTION 'Checkout balances unavailable' USING ERRCODE='42501'; END IF;
  message := 'checkout-v1|' || expires || '|' || encode(convert_to(NEW.id,'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."hotelId",'UTF8'),'hex') || '|' || encode(convert_to(a."userId",'UTF8'),'hex') || '|' ||
    encode(convert_to(a.action,'UTF8'),'hex') || '|' || balances || '|' ||
    CASE WHEN a.metadata->>'overrideReason' IS NULL THEN 'N' ELSE 'V' || encode(convert_to(a.metadata->>'overrideReason','UTF8'),'hex') END || '|' ||
    CASE WHEN a.metadata->>'checkoutRequestKey' IS NULL THEN 'N' ELSE 'V' || encode(convert_to(a.metadata->>'checkoutRequestKey','UTF8'),'hex') END || '|' ||
    CASE WHEN a.metadata->>'checkoutRequestFingerprint' IS NULL THEN 'N' ELSE 'V' || encode(convert_to(a.metadata->>'checkoutRequestFingerprint','UTF8'),'hex') END;
  expected := encode(public.hmac(convert_to(message,'UTF8'),secret_key,'sha256'),'hex');
  IF signature IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Checkout authorization invalid' USING ERRCODE='42501'; END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION financial_capability_private.guard_checkout() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER "Reservation_signed_checkout_prototype" AFTER UPDATE ON public."Reservation"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION financial_capability_private.guard_checkout();
