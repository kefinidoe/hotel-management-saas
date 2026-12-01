-- REVIEW DRAFT ONLY: NOT A MIGRATION, DO NOT EXECUTE OR DEPLOY.
-- This is an intentionally incomplete data-model proposal, not an activation
-- script. Triggers, privileges, all-writer revision coverage, provider state
-- transitions, capacity enforcement and rollout guards are not included.
-- No migration may be applied under the current order. See README.md.
-- No historical migration is changed; existing reversalOfId uniqueness remains.

ALTER TABLE "Reservation" ADD COLUMN "ledgerRevision" bigint NOT NULL DEFAULT 0;
-- Nullable: old payment currency cannot safely be inferred from current hotel settings.
-- Assignment and backfill require separately approved evidence and policy.
ALTER TABLE "Payment" ADD COLUMN "refundCurrency" text CHECK ("refundCurrency" ~ '^[A-Z]{3}$');
CREATE UNIQUE INDEX "Payment_id_hotelId_folioId_key" ON "Payment" ("id", "hotelId", "folioId");

CREATE TABLE "RefundOperation" (
  "id" text PRIMARY KEY,
  "hotelId" text NOT NULL,
  "folioId" text NOT NULL,
  "originalPaymentId" text NOT NULL,
  "amount" decimal(10,2) NOT NULL CHECK ("amount" > 0),
  "currency" text NOT NULL CHECK (char_length("currency") BETWEEN 3 AND 10),
  "actorId" text NOT NULL,
  "reason" text NOT NULL CHECK (char_length(btrim("reason")) BETWEEN 5 AND 2000),
  "idempotencyKey" text NOT NULL CHECK (char_length("idempotencyKey") BETWEEN 4 AND 128),
  "requestFingerprint" text NOT NULL CHECK ("requestFingerprint" ~ '^[0-9a-f]{64}$'),
  "provider" text NOT NULL,
  "providerKey" text NOT NULL,
  "providerReference" text,
  "state" text NOT NULL CHECK ("state" IN ('PENDING','PROCESSING','SUCCEEDED','FAILED','UNKNOWN')),
  "verifiedNoDisbursement" boolean NOT NULL DEFAULT false,
  CHECK (NOT "verifiedNoDisbursement" OR "state" = 'FAILED'),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "RefundOperation_original_tenant_folio_fkey" FOREIGN KEY ("originalPaymentId", "hotelId", "folioId") REFERENCES "Payment" ("id", "hotelId", "folioId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "RefundOperation_folio_tenant_fkey" FOREIGN KEY ("folioId", "hotelId") REFERENCES "Folio" ("id", "hotelId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "RefundOperation_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE RESTRICT,
  UNIQUE ("hotelId", "idempotencyKey"),
  UNIQUE ("provider", "hotelId", "providerKey"),
  UNIQUE ("id", "hotelId", "folioId")
);
CREATE INDEX "RefundOperation_original_idx" ON "RefundOperation" ("hotelId", "originalPaymentId", "state");

CREATE TABLE "RefundEvent" (
  "id" text PRIMARY KEY,
  "refundOperationId" text NOT NULL,
  "hotelId" text NOT NULL,
  "folioId" text NOT NULL,
  "actorId" text NOT NULL,
  "fromState" text,
  "toState" text NOT NULL CHECK ("toState" IN ('PENDING','PROCESSING','SUCCEEDED','FAILED','UNKNOWN')),
  "eventKey" text NOT NULL,
  "providerReference" text,
  -- A trusted adapter supplies these only after verifying evidence, which must
  -- also be retained in an approved secure durable store. A hash is not proof.
  "evidenceDigest" text CHECK ("evidenceDigest" ~ '^[0-9a-f]{64}$'),
  "evidenceReference" text,
  CHECK (("evidenceDigest" IS NULL) = ("evidenceReference" IS NULL)),
  "evidence" jsonb,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "RefundEvent_operation_fkey" FOREIGN KEY ("refundOperationId", "hotelId", "folioId") REFERENCES "RefundOperation" ("id", "hotelId", "folioId") ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT "RefundEvent_actor_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE RESTRICT,
  UNIQUE ("hotelId", "eventKey")
);
CREATE INDEX "RefundEvent_operation_idx" ON "RefundEvent" ("refundOperationId", "createdAt");

ALTER TABLE "Payment" ADD COLUMN "refundOperationId" text;
CREATE UNIQUE INDEX "Payment_refundOperationId_key" ON "Payment" ("refundOperationId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_refund_tenant_folio_fkey" FOREIGN KEY ("refundOperationId", "hotelId", "folioId") REFERENCES "RefundOperation" ("id", "hotelId", "folioId") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Candidate append-only guards, REVIEW ONLY. Ownership, grants, bypass of
-- triggers by privileged roles, cascade behavior, migration compatibility and
-- trigger ordering still require independent review and native testing.
-- These guards alone do NOT implement aggregate capacity or proof validation.
CREATE FUNCTION "refund_reject_event_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Refund events are append-only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER "RefundEvent_immutable" BEFORE UPDATE OR DELETE ON "RefundEvent"
FOR EACH ROW EXECUTE FUNCTION "refund_reject_event_mutation"();

CREATE FUNCTION "refund_reject_identity_mutation"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."id", NEW."hotelId", NEW."folioId", NEW."originalPaymentId", NEW."amount", NEW."currency", NEW."actorId", NEW."reason", NEW."idempotencyKey", NEW."requestFingerprint", NEW."provider", NEW."providerKey", NEW."createdAt")
    IS DISTINCT FROM
     (OLD."id", OLD."hotelId", OLD."folioId", OLD."originalPaymentId", OLD."amount", OLD."currency", OLD."actorId", OLD."reason", OLD."idempotencyKey", OLD."requestFingerprint", OLD."provider", OLD."providerKey", OLD."createdAt") THEN
    RAISE EXCEPTION 'Refund operation identity is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "RefundOperation_immutable_identity" BEFORE UPDATE ON "RefundOperation"
FOR EACH ROW EXECUTE FUNCTION "refund_reject_identity_mutation"();
CREATE TRIGGER "RefundOperation_no_delete" BEFORE DELETE ON "RefundOperation"
FOR EACH ROW EXECUTE FUNCTION "refund_reject_event_mutation"();
