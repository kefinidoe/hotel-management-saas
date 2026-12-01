-- REVIEW ONLY. NOT A MIGRATION. DO NOT EXECUTE OR DEPLOY.
-- Stores authenticated test-mode notification observations, not payout proof.
-- No FK is proposed until account ownership, retention, and cross-tenant keys
-- have been independently designed. Constraints below are not sufficient for
-- production or to guarantee the authenticity of the referenced capture.
CREATE TABLE "StripeWebhookInbox" (
  kind text NOT NULL CHECK (kind = 'STRIPE_TEST_WEBHOOK_OBSERVATION'),
  "accountId" text NOT NULL,
  "eventId" text NOT NULL,
  "eventType" text NOT NULL CHECK ("eventType" IN ('refund.created','refund.updated','refund.failed')),
  "hotelId" text NOT NULL,
  "folioId" text NOT NULL,
  "operationId" text NOT NULL,
  "providerKey" text NOT NULL,
  "refundId" text NOT NULL,
  "chargeId" text NOT NULL,
  "amountMinor" integer NOT NULL CHECK ("amountMinor" BETWEEN 1 AND 99999999),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  "providerStatus" text NOT NULL CHECK ("providerStatus" IN ('pending','requires_action','succeeded','failed','canceled')),
  "bodyDigest" text NOT NULL CHECK ("bodyDigest" ~ '^[a-f0-9]{64}$'),
  "receivedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("accountId", "eventId")
);
-- TODO: immutable verified account-to-hotel mapping; composite tenant FKs;
-- role privileges/append-only policy; account/event uniqueness under mapping
-- changes; source provenance and protected evidence vault; delivery retention;
-- incident handling, rate limits, availability, event ordering, key rotation,
-- backup/restore, schema compatibility and independent database/security review.
