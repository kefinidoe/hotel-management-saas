-- REVIEW-ONLY SCHEMA SKETCH. NOT A MIGRATION. DO NOT EXECUTE OR DEPLOY.
-- Stripe TEST-mode capture provenance is a candidate provider experiment, not
-- an accounting, commercial, live-provider or migration approval. This sketch
-- depends on the proposed Payment (id, hotelId, folioId) unique key in 001.
-- Existing manual cash/M-Pesa/etc. payments must never be backfilled by guess.
CREATE TABLE "StripeCapturedPayment" (
  "hotelId" text NOT NULL,
  "folioId" text NOT NULL,
  "paymentId" text NOT NULL,
  "stripeAccountId" text NOT NULL,
  "chargeId" text NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  "minorUnitExponent" smallint NOT NULL CHECK ("minorUnitExponent" BETWEEN 0 AND 3),
  "capturedMinor" bigint NOT NULL CHECK ("capturedMinor" BETWEEN 1 AND 99999999),
  "sourceEvidenceDigest" text NOT NULL CHECK ("sourceEvidenceDigest" ~ '^[0-9a-f]{64}$'),
  "sourceEvidenceReference" text NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("hotelId", "paymentId"),
  UNIQUE ("stripeAccountId", "chargeId"),
  FOREIGN KEY ("paymentId", "hotelId", "folioId") REFERENCES "Payment" (id, "hotelId", "folioId") ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- TODO BEFORE CONSIDERATION: tenant-account binding, account-scoped capability,
-- immutable source and original payment, provider evidence acquisition/vault,
-- test/live identity separation, roles, append-only protections, currency-unit
-- table/version, refund-to-reversal shared DB capacity, provider event evidence,
-- matching operations and audit, retention, restore and ownership, legacy/direct
-- writers, permissions and independent review. Do not execute as written.
