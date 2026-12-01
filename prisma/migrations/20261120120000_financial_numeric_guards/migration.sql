-- Protect core financial amounts against PostgreSQL numeric NaN for every
-- ordinary database writer. Validated checks deliberately abort on corrupt
-- historical data rather than changing accounting records. Numeric typmods
-- already reject infinities. NULL reservation discounts remain allowed.
ALTER TABLE "FolioItem" ADD CONSTRAINT "FolioItem_finite_financial_values_check"
  CHECK ("unitPrice" <> 'NaN'::numeric AND "taxRate" <> 'NaN'::numeric AND total <> 'NaN'::numeric);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_finite_amount_check"
  CHECK (amount <> 'NaN'::numeric);
ALTER TABLE "Order" ADD CONSTRAINT "Order_finite_total_check"
  CHECK (total <> 'NaN'::numeric);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_finite_financial_values_check"
  CHECK ("unitPrice" <> 'NaN'::numeric AND total <> 'NaN'::numeric);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_finite_amount_check"
  CHECK (amount <> 'NaN'::numeric);
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_finite_discount_check"
  CHECK (discount IS NULL OR discount <> 'NaN'::numeric);

-- The row-level append-only protection does not fire for TRUNCATE.
CREATE TRIGGER "FolioAdjustment_reject_truncate"
  BEFORE TRUNCATE ON "FolioAdjustment" FOR EACH STATEMENT
  EXECUTE FUNCTION "reject_folio_adjustment_mutation"();
