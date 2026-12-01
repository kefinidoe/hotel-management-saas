-- Read-only aggregate preflight, NOT authorization to deploy or repair.
-- Run with a read-only role, against an independently verified target. Counts
-- can become stale immediately; a cutover must recheck while writes are blocked.
SELECT
  count(*) AS invoice_rows,
  count(*) FILTER (WHERE s."id" IS NULL) AS orphan_subscription_rows,
  count(*) FILTER (WHERE s."id" IS NOT NULL AND i."hotelId" IS DISTINCT FROM s."hotelId") AS cross_tenant_rows,
  count(*) FILTER (WHERE i."subtotal" = 'NaN'::numeric) AS subtotal_nan_rows,
  count(*) FILTER (WHERE i."taxAmount" = 'NaN'::numeric) AS tax_nan_rows,
  count(*) FILTER (WHERE i."amount" = 'NaN'::numeric) AS amount_nan_rows,
  count(*) FILTER (WHERE i."amountPaid" = 'NaN'::numeric) AS paid_nan_rows
FROM "SubscriptionInvoice" i LEFT JOIN "Subscription" s ON s."id" = i."subscriptionId";
