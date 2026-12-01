-- LOCAL RESEARCH ONLY. Install only after settlement-guard.DRAFT.sql in a
-- verified disposable database. Not a migration or production authorization.
CREATE FUNCTION financial_capability_private.guard_reversal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE secret_key bytea; expires text; signature text; message text; expected text;
BEGIN
  IF NEW."reversalOfId" IS NULL THEN RETURN NEW; END IF;
  expires := current_setting('app.reversal_expires',true);
  signature := current_setting('app.reversal_signature',true);
  IF expires IS NULL OR expires !~ '^[0-9]{10}$' OR signature IS NULL OR signature !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Signed reversal authorization required' USING ERRCODE='42501';
  END IF;
  IF expires::bigint < floor(extract(epoch FROM clock_timestamp())) OR expires::bigint > floor(extract(epoch FROM clock_timestamp())) + 30 THEN
    RAISE EXCEPTION 'Reversal authorization expired or invalid' USING ERRCODE='42501';
  END IF;
  SELECT k.secret INTO secret_key FROM financial_capability_private.key_material k WHERE id;
  IF secret_key IS NULL THEN RAISE EXCEPTION 'Reversal authorization unavailable' USING ERRCODE='42501'; END IF;
  message := 'reversal-v1|' || expires || '|' ||
    encode(convert_to(NEW.id,'UTF8'),'hex') || '|' || encode(convert_to(NEW."hotelId",'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."cashierId",'UTF8'),'hex') || '|' || encode(convert_to(NEW."folioId",'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."paymentMethodId",'UTF8'),'hex') || '|' || encode(convert_to(NEW.amount::text,'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."reversalOfId",'UTF8'),'hex') || '|' || encode(convert_to(NEW."reversalReason",'UTF8'),'hex') || '|' ||
    CASE WHEN NEW."idempotencyKey" IS NULL THEN 'N' ELSE 'V' || encode(convert_to(NEW."idempotencyKey",'UTF8'),'hex') END || '|' ||
    CASE WHEN NEW."requestFingerprint" IS NULL THEN 'N' ELSE 'V' || encode(convert_to(NEW."requestFingerprint",'UTF8'),'hex') END;
  expected := encode(public.hmac(convert_to(message,'UTF8'),secret_key,'sha256'),'hex');
  IF signature IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Reversal authorization invalid' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION financial_capability_private.guard_reversal() FROM PUBLIC;
CREATE TRIGGER "Payment_02_signed_reversal_prototype" BEFORE INSERT ON public."Payment"
FOR EACH ROW EXECUTE FUNCTION financial_capability_private.guard_reversal();
