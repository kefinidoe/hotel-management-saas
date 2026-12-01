-- REVIEW DRAFT ONLY. NOT A MIGRATION. DO NOT DEPLOY.
-- Execute only inside one transaction on a verified disposable database.
-- This intentionally validates all existing rows immediately; invalid historical
-- data aborts the transaction. It makes no attempt to repair financial records.
-- Requires schema/role/lock/compatibility review before a production migration.

CREATE UNIQUE INDEX "Subscription_id_hotelId_integrity_key"
  ON "Subscription" ("id", "hotelId");

ALTER TABLE "SubscriptionInvoice"
  ADD CONSTRAINT "SubscriptionInvoice_subscription_tenant_integrity_fkey"
  FOREIGN KEY ("subscriptionId", "hotelId")
  REFERENCES "Subscription" ("id", "hotelId")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

-- PostgreSQL numeric NaN compares greater than all ordinary numbers, so the
-- existing >= 0 check does NOT exclude it. Numeric(10,2) rejects infinities,
-- but compare against NaN explicitly for all four independently writable fields.
ALTER TABLE "SubscriptionInvoice"
  ADD CONSTRAINT "SubscriptionInvoice_amounts_finite_integrity_check"
  CHECK (
    "subtotal" <> 'NaN'::numeric AND
    "taxAmount" <> 'NaN'::numeric AND
    "amount" <> 'NaN'::numeric AND
    "amountPaid" <> 'NaN'::numeric
  );
