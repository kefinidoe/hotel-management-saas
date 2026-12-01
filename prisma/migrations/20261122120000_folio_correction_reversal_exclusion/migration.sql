-- Corrections and payment reversals have no approved shared accounting policy.
-- Retain existing history, but refuse migration if the two already coexist.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "FolioAdjustment" a JOIN "Payment" p ON p."folioId"=a."folioId" AND p."hotelId"=a."hotelId" WHERE p."reversalOfId" IS NOT NULL) THEN
    RAISE EXCEPTION 'A folio contains both corrections and reversals; reconcile before migration' USING ERRCODE='23514';
  END IF;
END $$;

-- One durable mode per folio. Unique-index conflict resolution arbitrates
-- concurrent writers even when their statement snapshots were taken earlier.
CREATE TABLE "FolioFinancialMode" (
  "hotelId" text NOT NULL,
  "folioId" text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('CORRECTION','REVERSAL')),
  PRIMARY KEY ("hotelId", "folioId"),
  FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio" (id, "hotelId") ON UPDATE RESTRICT ON DELETE RESTRICT
);
INSERT INTO "FolioFinancialMode" ("hotelId", "folioId", kind)
  SELECT DISTINCT "hotelId", "folioId", 'CORRECTION' FROM "FolioAdjustment";
INSERT INTO "FolioFinancialMode" ("hotelId", "folioId", kind)
  SELECT DISTINCT "hotelId", "folioId", 'REVERSAL' FROM "Payment" WHERE "reversalOfId" IS NOT NULL;

CREATE FUNCTION "protect_folio_financial_mode"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Folio financial mode is immutable' USING ERRCODE='23514';
END $$;
CREATE TRIGGER "FolioFinancialMode_immutable" BEFORE UPDATE OR DELETE ON "FolioFinancialMode"
FOR EACH ROW EXECUTE FUNCTION "protect_folio_financial_mode"();
CREATE TRIGGER "FolioFinancialMode_reject_truncate" BEFORE TRUNCATE ON "FolioFinancialMode"
FOR EACH STATEMENT EXECUTE FUNCTION "protect_folio_financial_mode"();

CREATE FUNCTION "claim_folio_financial_mode"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE requested text; claimed text;
BEGIN
  IF TG_TABLE_NAME = 'Payment' THEN
    IF NEW."reversalOfId" IS NULL THEN RETURN NEW; END IF;
    requested := 'REVERSAL';
  ELSE requested := 'CORRECTION'; END IF;
  INSERT INTO "FolioFinancialMode" ("hotelId", "folioId", kind)
    VALUES (NEW."hotelId", NEW."folioId", requested)
    ON CONFLICT ("hotelId", "folioId") DO UPDATE SET kind="FolioFinancialMode".kind
      WHERE "FolioFinancialMode".kind = EXCLUDED.kind
    RETURNING kind INTO claimed;
  IF claimed IS NULL THEN RAISE EXCEPTION 'Corrections and reversals cannot be mixed on a folio' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Payment_claim_folio_financial_mode" BEFORE INSERT ON "Payment"
FOR EACH ROW EXECUTE FUNCTION "claim_folio_financial_mode"();
CREATE TRIGGER "FolioAdjustment_claim_financial_mode" BEFORE INSERT ON "FolioAdjustment"
FOR EACH ROW EXECUTE FUNCTION "claim_folio_financial_mode"();

-- Row-level payment protection does not run for TRUNCATE.
CREATE FUNCTION "reject_payment_truncate"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Payment history cannot be truncated' USING ERRCODE='23514'; END $$;
CREATE TRIGGER "Payment_reject_truncate" BEFORE TRUNCATE ON "Payment"
FOR EACH STATEMENT EXECUTE FUNCTION "reject_payment_truncate"();
