-- ISOLATED REVIEW EXPERIMENT ONLY. NOT A MIGRATION. DO NOT APPLY TO A SHARED DATABASE.
-- Requires the V2 candidate role and migrated schema on an empty disposable cluster.
-- This prototype protects two internal coordination tables from direct runtime SQL;
-- it does NOT authenticate end users or isolate tenants. Independent review required.
BEGIN;
DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_financial_trigger_owner') THEN
    RAISE EXCEPTION 'Experimental trigger owner already exists';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hotel_saas_runtime') THEN
    RAISE EXCEPTION 'Experimental runtime role is missing';
  END IF;
END
$preflight$;
CREATE ROLE hms_financial_trigger_owner NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO hms_financial_trigger_owner;
GRANT SELECT, INSERT, UPDATE ON public."FolioFinancialMode", public."FolioCorrectionCapacity" TO hms_financial_trigger_owner;
-- The capacity function locks its source item with SELECT FOR UPDATE.
GRANT SELECT, UPDATE ON public."FolioItem" TO hms_financial_trigger_owner;
REVOKE SELECT, INSERT, UPDATE ON public."FolioFinancialMode", public."FolioCorrectionCapacity" FROM hotel_saas_runtime;
DROP POLICY IF EXISTS "FolioFinancialMode_runtime" ON public."FolioFinancialMode";
DROP POLICY IF EXISTS "FolioCorrectionCapacity_runtime" ON public."FolioCorrectionCapacity";
CREATE POLICY "FolioFinancialMode_trigger_owner" ON public."FolioFinancialMode"
  TO hms_financial_trigger_owner USING (true) WITH CHECK (true);
CREATE POLICY "FolioCorrectionCapacity_trigger_owner" ON public."FolioCorrectionCapacity"
  TO hms_financial_trigger_owner USING (true) WITH CHECK (true);
CREATE POLICY "FolioItem_trigger_owner_select" ON public."FolioItem"
  FOR SELECT TO hms_financial_trigger_owner USING (true);
CREATE POLICY "FolioItem_trigger_owner_update" ON public."FolioItem"
  FOR UPDATE TO hms_financial_trigger_owner USING (true) WITH CHECK (true);
DO $verify_runtime$
BEGIN
  IF pg_has_role('hotel_saas_runtime', 'hms_financial_trigger_owner', 'MEMBER') OR
     EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname IN ('FolioFinancialMode','FolioCorrectionCapacity')
         AND (has_table_privilege('hotel_saas_runtime',c.oid,'SELECT') OR
              has_table_privilege('hotel_saas_runtime',c.oid,'INSERT') OR
              has_table_privilege('hotel_saas_runtime',c.oid,'UPDATE') OR
              has_table_privilege('hotel_saas_runtime',c.oid,'DELETE') OR
              has_table_privilege('hotel_saas_runtime',c.oid,'TRUNCATE') OR
              has_table_privilege('hotel_saas_runtime',c.oid,'TRIGGER') OR
              has_any_column_privilege('hotel_saas_runtime',c.oid,'SELECT') OR
              has_any_column_privilege('hotel_saas_runtime',c.oid,'INSERT') OR
              has_any_column_privilege('hotel_saas_runtime',c.oid,'UPDATE'))) THEN
    RAISE EXCEPTION 'Runtime retains unsafe access to internal financial tables';
  END IF;
END
$verify_runtime$;

-- Explicitly qualify application objects; a caller-controlled search_path or
-- temporary table must not redirect privileged access. pg_catalog contains builtins.
CREATE OR REPLACE FUNCTION public."claim_folio_financial_mode"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE requested text; claimed text;
BEGIN
  IF TG_TABLE_NAME = 'Payment' THEN
    IF NEW."reversalOfId" IS NULL THEN RETURN NEW; END IF;
    requested := 'REVERSAL';
  ELSE requested := 'CORRECTION'; END IF;
  INSERT INTO public."FolioFinancialMode" ("hotelId", "folioId", kind)
    VALUES (NEW."hotelId", NEW."folioId", requested)
    ON CONFLICT ("hotelId", "folioId") DO UPDATE SET kind="FolioFinancialMode".kind
      WHERE "FolioFinancialMode".kind = EXCLUDED.kind
    RETURNING kind INTO claimed;
  IF claimed IS NULL THEN RAISE EXCEPTION 'Corrections and reversals cannot be mixed on a folio' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public."reserve_folio_correction_capacity"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE source_total numeric; reserved numeric;
BEGIN
  SELECT total INTO source_total FROM public."FolioItem" WHERE id=NEW."sourceItemId" AND "folioId"=NEW."folioId" FOR UPDATE;
  IF source_total IS NULL OR source_total='NaN'::numeric OR source_total=0 OR (source_total>0)=(NEW.amount>0) OR abs(NEW.amount)>abs(source_total) THEN
    RAISE EXCEPTION 'Invalid correction source or amount' USING ERRCODE='23514';
  END IF;
  INSERT INTO public."FolioCorrectionCapacity" ("hotelId", "folioId", "sourceItemId", capacity, used)
    VALUES (NEW."hotelId", NEW."folioId", NEW."sourceItemId", abs(source_total), abs(NEW.amount))
    ON CONFLICT ("hotelId", "folioId", "sourceItemId") DO UPDATE
      SET used="FolioCorrectionCapacity".used + EXCLUDED.used
      WHERE "FolioCorrectionCapacity".capacity=EXCLUDED.capacity
        AND "FolioCorrectionCapacity".used + EXCLUDED.used <= "FolioCorrectionCapacity".capacity
    RETURNING used INTO reserved;
  IF reserved IS NULL THEN RAISE EXCEPTION 'Correction exceeds remaining source capacity' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
-- PostgreSQL requires CREATE on the containing schema to transfer function ownership.
-- This short-lived grant is only for the NOLOGIN experimental owner.
GRANT CREATE ON SCHEMA public TO hms_financial_trigger_owner;
ALTER FUNCTION public."claim_folio_financial_mode"() OWNER TO hms_financial_trigger_owner;
ALTER FUNCTION public."reserve_folio_correction_capacity"() OWNER TO hms_financial_trigger_owner;
REVOKE CREATE ON SCHEMA public FROM hms_financial_trigger_owner;
REVOKE ALL ON FUNCTION public."claim_folio_financial_mode"() FROM PUBLIC;
REVOKE ALL ON FUNCTION public."reserve_folio_correction_capacity"() FROM PUBLIC;
DO $verify_boundary$
BEGIN
  IF has_schema_privilege('hms_financial_trigger_owner', 'public', 'CREATE') OR
     has_function_privilege('hotel_saas_runtime', 'public."claim_folio_financial_mode"()', 'EXECUTE') OR
     has_function_privilege('hotel_saas_runtime', 'public."reserve_folio_correction_capacity"()', 'EXECUTE') OR
     EXISTS (SELECT 1 FROM pg_proc p
       CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
       WHERE p.oid IN ('public."claim_folio_financial_mode"()'::regprocedure,
                       'public."reserve_folio_correction_capacity"()'::regprocedure)
         AND a.privilege_type = 'EXECUTE' AND a.grantee <> p.proowner) THEN
    RAISE EXCEPTION 'Experimental function or schema grants are unsafe';
  END IF;
END
$verify_boundary$;
COMMIT;
