-- Validate existing rows transactionally; do not rewrite historical invoices.
-- The composite foreign key prevents future cross-hotel invoice links even for
-- writers that do not use the application. Existing inconsistencies abort the
-- migration and require investigation, not silent repair.
CREATE UNIQUE INDEX "Subscription_id_hotelId_integrity_key"
  ON "Subscription" ("id", "hotelId");

ALTER TABLE "SubscriptionInvoice"
  ADD CONSTRAINT "SubscriptionInvoice_subscription_tenant_integrity_fkey"
  FOREIGN KEY ("subscriptionId", "hotelId")
  REFERENCES "Subscription" ("id", "hotelId")
  ON DELETE RESTRICT ON UPDATE RESTRICT;

-- PostgreSQL numeric NaN satisfies >= 0, so explicitly exclude it from all
-- independently writable invoice amounts. numeric(10,2) rejects infinities.
ALTER TABLE "SubscriptionInvoice"
  ADD CONSTRAINT "SubscriptionInvoice_amounts_finite_integrity_check"
  CHECK (
    "subtotal" <> 'NaN'::numeric AND
    "taxAmount" <> 'NaN'::numeric AND
    "amount" <> 'NaN'::numeric AND
    "amountPaid" <> 'NaN'::numeric
  );
