-- REVIEW ONLY: NOT A MIGRATION. DO NOT EXECUTE OR DEPLOY.
-- Requires separately reviewed tenant-composite identity/FKs, locking,
-- append-only permissions, original-source eligibility and refund invariants.
-- Missing revision enforcement, restricted direct ledger writes, operation
-- grants, restore policy and independent accounting/security approval.
CREATE UNIQUE INDEX "FolioItem_id_folioId_key" ON "FolioItem" (id, "folioId");
CREATE TABLE "FolioAdjustment" (
  id text PRIMARY KEY,
  "hotelId" text NOT NULL,
  "folioId" text NOT NULL,
  "sourceItemId" text NOT NULL,
  "postingItemId" text NOT NULL UNIQUE,
  amount decimal(10,2) NOT NULL CHECK (amount <> 0),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 2000),
  "actorId" text NOT NULL,
  "idempotencyKey" text NOT NULL CHECK (char_length("idempotencyKey") BETWEEN 4 AND 128),
  "requestFingerprint" text NOT NULL CHECK ("requestFingerprint" ~ '^[0-9a-f]{64}$'),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("hotelId", "idempotencyKey"),
  FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio" (id, "hotelId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("sourceItemId", "folioId") REFERENCES "FolioItem" (id, "folioId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("postingItemId", "folioId") REFERENCES "FolioItem" (id, "folioId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY ("actorId") REFERENCES "User" (id) ON DELETE RESTRICT,
  CHECK ("sourceItemId" <> "postingItemId")
);
-- Candidate guard; privileged trigger disablement, cascading deletion, source
-- and posting mutation, tenant ownership and every other financial writer need
-- additional independent review and enforcement before this is safe.
CREATE FUNCTION "reject_folio_adjustment_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Folio adjustments are append-only' USING ERRCODE = '23514'; END;
$$;
CREATE TRIGGER "FolioAdjustment_immutable" BEFORE UPDATE OR DELETE ON "FolioAdjustment"
FOR EACH ROW EXECUTE FUNCTION "reject_folio_adjustment_mutation"();
