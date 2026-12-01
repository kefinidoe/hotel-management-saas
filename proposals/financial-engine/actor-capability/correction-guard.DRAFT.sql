-- LOCAL RESEARCH ONLY. Requires settlement-guard.DRAFT.sql's private key table.
-- Not a migration or production authorization.
CREATE FUNCTION financial_capability_private.guard_correction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE secret_key bytea; expires text; signature text; message text; expected text;
BEGIN
  expires := current_setting('app.correction_expires',true);
  signature := current_setting('app.correction_signature',true);
  IF expires IS NULL OR expires !~ '^[0-9]{10}$' OR signature IS NULL OR signature !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Signed correction authorization required' USING ERRCODE='42501';
  END IF;
  IF expires::bigint < floor(extract(epoch FROM clock_timestamp())) OR expires::bigint > floor(extract(epoch FROM clock_timestamp())) + 30 THEN
    RAISE EXCEPTION 'Correction authorization expired or invalid' USING ERRCODE='42501';
  END IF;
  SELECT k.secret INTO secret_key FROM financial_capability_private.key_material k WHERE id;
  IF secret_key IS NULL THEN RAISE EXCEPTION 'Correction authorization unavailable' USING ERRCODE='42501'; END IF;
  message := 'correction-v1|' || expires || '|' ||
    encode(convert_to(NEW.id,'UTF8'),'hex') || '|' || encode(convert_to(NEW."hotelId",'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."actorId",'UTF8'),'hex') || '|' || encode(convert_to(NEW."folioId",'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."sourceItemId",'UTF8'),'hex') || '|' || encode(convert_to(NEW."postingItemId",'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW.amount::text,'UTF8'),'hex') || '|' || encode(convert_to(NEW.reason,'UTF8'),'hex') || '|' ||
    encode(convert_to(NEW."idempotencyKey",'UTF8'),'hex') || '|' || encode(convert_to(NEW."requestFingerprint",'UTF8'),'hex');
  expected := encode(public.hmac(convert_to(message,'UTF8'),secret_key,'sha256'),'hex');
  IF signature IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Correction authorization invalid' USING ERRCODE='42501'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION financial_capability_private.guard_correction() FROM PUBLIC;
CREATE TRIGGER "FolioAdjustment_01_signed_correction_prototype" BEFORE INSERT ON public."FolioAdjustment"
FOR EACH ROW EXECUTE FUNCTION financial_capability_private.guard_correction();
