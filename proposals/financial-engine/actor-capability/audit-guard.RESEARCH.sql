-- ISOLATED RESEARCH ONLY. NOT A MIGRATION OR A DEPLOYMENT PLAN.
-- A separate trusted signer and independent key custody are prerequisites.
-- Does not authenticate the signer, authorize business writes, or guard other tables.
-- Requires a reviewed, non-writable public pgcrypto installation. The owner in the
-- fixture is intentionally privileged; real ownership/rotation is not solved.
CREATE SCHEMA audit_actor_research;
REVOKE ALL ON SCHEMA audit_actor_research FROM PUBLIC;
CREATE TABLE audit_actor_research.secret (id boolean PRIMARY KEY DEFAULT true CHECK (id), key bytea NOT NULL CHECK (octet_length(key)=32));
CREATE TABLE audit_actor_research.used_nonce (nonce text PRIMARY KEY, expires_at bigint NOT NULL);
REVOKE ALL ON ALL TABLES IN SCHEMA audit_actor_research FROM PUBLIC;

CREATE FUNCTION audit_actor_research.verify_audit_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog SET lock_timeout = '1s' AS $$
DECLARE exp text; nonce text; sig text; message text; secret_key bytea; expected text; now_epoch bigint;
BEGIN
  exp := current_setting('app.audit_exp', true);
  nonce := current_setting('app.audit_nonce', true);
  sig := current_setting('app.audit_signature', true);
  IF exp IS NULL OR exp !~ '^[0-9]{10}$' OR nonce IS NULL OR nonce !~ '^[a-f0-9]{32}$' OR sig IS NULL OR sig !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Signed audit evidence required' USING ERRCODE='42501';
  END IF;
  now_epoch := floor(extract(epoch FROM clock_timestamp()))::bigint;
  IF exp::bigint < now_epoch OR exp::bigint > now_epoch + 30 THEN
    RAISE EXCEPTION 'Audit capability expired or invalid' USING ERRCODE='42501';
  END IF;
  IF octet_length(coalesce(NEW.metadata::text,'')) > 65536 OR NEW."createdAt" IS NULL THEN
    RAISE EXCEPTION 'Audit capability payload invalid' USING ERRCODE='42501';
  END IF;
  SELECT key INTO secret_key FROM audit_actor_research.secret WHERE id=true;
  IF secret_key IS NULL THEN RAISE EXCEPTION 'Audit verifier unavailable' USING ERRCODE='42501'; END IF;
  -- Every stored field is bound. Hex with explicit null markers is unambiguous;
  -- timestamp is represented in milliseconds matching Prisma timestamp(3).
  message := 'audit-actor-research-v1|' || exp || '|' || nonce || '|' || txid_current()::text || '|' ||
    encode(convert_to(NEW.id,'UTF8'),'hex') || '|' ||
    CASE WHEN NEW."hotelId" IS NULL THEN 'N' ELSE 'V'||encode(convert_to(NEW."hotelId",'UTF8'),'hex') END || '|' ||
    CASE WHEN NEW."userId" IS NULL THEN 'N' ELSE 'V'||encode(convert_to(NEW."userId",'UTF8'),'hex') END || '|' ||
    encode(convert_to(NEW.action,'UTF8'),'hex') || '|' || encode(convert_to(NEW.entity,'UTF8'),'hex') || '|' ||
    CASE WHEN NEW."entityId" IS NULL THEN 'N' ELSE 'V'||encode(convert_to(NEW."entityId",'UTF8'),'hex') END || '|' ||
    CASE WHEN NEW.metadata IS NULL THEN 'N' ELSE 'V'||encode(convert_to(NEW.metadata::text,'UTF8'),'hex') END || '|' ||
    CASE WHEN NEW."ipAddress" IS NULL THEN 'N' ELSE 'V'||encode(convert_to(NEW."ipAddress",'UTF8'),'hex') END || '|' ||
    floor(extract(epoch FROM NEW."createdAt")*1000)::bigint::text;
  expected := encode(public.hmac(convert_to(message,'UTF8'), secret_key, 'sha256'), 'hex');
  IF sig IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Audit capability invalid' USING ERRCODE='42501'; END IF;
  -- Bound the wait on a competing transaction. Recheck after the insert: a
  -- claim that expired while waiting must roll back along with its nonce.
  INSERT INTO audit_actor_research.used_nonce(nonce,expires_at) VALUES (nonce,exp::bigint);
  IF exp::bigint < floor(extract(epoch FROM clock_timestamp()))::bigint THEN
    RAISE EXCEPTION 'Audit capability expired while waiting' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION audit_actor_research.verify_audit_insert() FROM PUBLIC;
CREATE TRIGGER "AuditLog_signed_actor_research" BEFORE INSERT ON public."AuditLog"
FOR EACH ROW EXECUTE FUNCTION audit_actor_research.verify_audit_insert();
