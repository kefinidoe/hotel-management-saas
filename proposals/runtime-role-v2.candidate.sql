-- EXPERIMENTAL V2: NOT SAFE TO DEPLOY. This role permits direct writes to internal
-- financial coordination tables and cannot authenticate end users.
-- PROPOSAL ONLY. Do not apply to Supabase or production without a reviewed
-- role rollout, TLS/credential plan, full application permission testing, and
-- explicit deployment approval. CI applies this only to a verified disposable
-- PostgreSQL database. The role is deliberately NOLOGIN and has no password.
-- Database roles are cluster-wide; role-name collisions fail closed.
BEGIN;
DO $preflight$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hotel_saas_runtime') THEN
    RAISE EXCEPTION 'hotel_saas_runtime already exists; inspect before provisioning';
  END IF;
END
$preflight$;
CREATE ROLE hotel_saas_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA public TO hotel_saas_runtime;
-- These are bounded application-table grants, not per-operation least privilege.
-- The existing shared-role architecture still relies on app tenant isolation.
-- New tables do not get grants automatically and require explicit review.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public."Hotel",
  public."Subscription",
  public."SubscriptionInvoice",
  public."HotelMembership",
  public."User",
  public."HotelMealPricing",
  public."MealPlanRate",
  public."OccupancyRateRule",
  public."RoomType",
  public."Room",
  public."Guest",
  public."Reservation",
  public."ReservationRoom",
  public."Folio",
  public."FolioItem",
  public."PaymentMethod",
  public."Payment",
  public."HousekeepingTask",
  public."MaintenanceTicket",
  public."MenuCategory",
  public."MenuItem",
  public."Order",
  public."OrderItem",
  public."InventoryRequest",
  public."InventoryItem",
  public."Recipe",
  public."RecipeIngredient",
  public."StockMovement",
  public."Purchase",
  public."Wastage",
  public."Expense",
  public."Notification",
  public."NotificationReceipt",
  public."OccupancyType",
  public."RoomTypeOccupancy",
  public."MealPlanConfig",
  public."MealPlanRoomType",
  public."RateAdjustment",
  public."ExtraBedRule",
  public."ChildPricingRule",
  public."TaxRule",
  public."HotelPricingSettings",
  public."ReservationPriceSnapshot",
  public."ReservationPriceChange",
  public."ReservationExtension",
  public."AuthRateLimitBucket"
TO hotel_saas_runtime;
-- Server-only outbox access; this shared role is not a tenant isolation boundary.
GRANT SELECT, INSERT, UPDATE ON TABLE public."SubscriptionNotificationOutbox" TO hotel_saas_runtime;
CREATE POLICY "SubscriptionNotificationOutbox_runtime" ON public."SubscriptionNotificationOutbox"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
GRANT SELECT, INSERT ON TABLE public."AuditLog" TO hotel_saas_runtime;
-- Direct application SQL and invoker-security triggers require these grants.
-- WARNING: direct access can forge records or exhaust capacity; not deployable.
GRANT SELECT, INSERT ON TABLE public."FolioAdjustment" TO hotel_saas_runtime;
GRANT SELECT, INSERT, UPDATE ON TABLE public."FolioFinancialMode", public."FolioCorrectionCapacity" TO hotel_saas_runtime;

-- Shared runtime role policies matching the explicit grants above.
-- These do NOT grant access to PUBLIC, anon, or authenticated and are NOT
-- a database-level tenant isolation boundary.
CREATE POLICY "Hotel_runtime" ON public."Hotel"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Subscription_runtime" ON public."Subscription"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "SubscriptionInvoice_runtime" ON public."SubscriptionInvoice"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "HotelMembership_runtime" ON public."HotelMembership"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "User_runtime" ON public."User"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "HotelMealPricing_runtime" ON public."HotelMealPricing"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "MealPlanRate_runtime" ON public."MealPlanRate"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "OccupancyRateRule_runtime" ON public."OccupancyRateRule"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "RoomType_runtime" ON public."RoomType"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Room_runtime" ON public."Room"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Guest_runtime" ON public."Guest"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Reservation_runtime" ON public."Reservation"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "ReservationRoom_runtime" ON public."ReservationRoom"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Folio_runtime" ON public."Folio"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "FolioItem_runtime" ON public."FolioItem"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "PaymentMethod_runtime" ON public."PaymentMethod"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Payment_runtime" ON public."Payment"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "HousekeepingTask_runtime" ON public."HousekeepingTask"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "MaintenanceTicket_runtime" ON public."MaintenanceTicket"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "MenuCategory_runtime" ON public."MenuCategory"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "MenuItem_runtime" ON public."MenuItem"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Order_runtime" ON public."Order"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "OrderItem_runtime" ON public."OrderItem"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "InventoryRequest_runtime" ON public."InventoryRequest"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "InventoryItem_runtime" ON public."InventoryItem"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Recipe_runtime" ON public."Recipe"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "RecipeIngredient_runtime" ON public."RecipeIngredient"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "StockMovement_runtime" ON public."StockMovement"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Purchase_runtime" ON public."Purchase"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Wastage_runtime" ON public."Wastage"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Expense_runtime" ON public."Expense"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "Notification_runtime" ON public."Notification"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "NotificationReceipt_runtime" ON public."NotificationReceipt"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "OccupancyType_runtime" ON public."OccupancyType"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "RoomTypeOccupancy_runtime" ON public."RoomTypeOccupancy"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "MealPlanConfig_runtime" ON public."MealPlanConfig"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "MealPlanRoomType_runtime" ON public."MealPlanRoomType"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "RateAdjustment_runtime" ON public."RateAdjustment"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "ExtraBedRule_runtime" ON public."ExtraBedRule"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "ChildPricingRule_runtime" ON public."ChildPricingRule"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "TaxRule_runtime" ON public."TaxRule"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "HotelPricingSettings_runtime" ON public."HotelPricingSettings"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "ReservationPriceSnapshot_runtime" ON public."ReservationPriceSnapshot"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "ReservationPriceChange_runtime" ON public."ReservationPriceChange"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "ReservationExtension_runtime" ON public."ReservationExtension"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "AuthRateLimitBucket_runtime" ON public."AuthRateLimitBucket"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "AuditLog_runtime_select" ON public."AuditLog"
  FOR SELECT TO hotel_saas_runtime USING (true);
CREATE POLICY "AuditLog_runtime_insert" ON public."AuditLog"
  FOR INSERT TO hotel_saas_runtime WITH CHECK (true);
CREATE POLICY "FolioAdjustment_runtime_select" ON public."FolioAdjustment"
  FOR SELECT TO hotel_saas_runtime USING (true);
CREATE POLICY "FolioAdjustment_runtime_insert" ON public."FolioAdjustment"
  FOR INSERT TO hotel_saas_runtime WITH CHECK (true);
CREATE POLICY "FolioFinancialMode_runtime" ON public."FolioFinancialMode"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
CREATE POLICY "FolioCorrectionCapacity_runtime" ON public."FolioCorrectionCapacity"
  TO hotel_saas_runtime USING (true) WITH CHECK (true);
-- The startup gate needs only these columns; the ledger remains non-writable.
GRANT SELECT (migration_name, checksum, finished_at, rolled_back_at)
  ON TABLE public."_prisma_migrations" TO hotel_saas_runtime;
DO $verify$
DECLARE role_oid oid := 'hotel_saas_runtime'::regrole;
BEGIN
  IF has_schema_privilege(role_oid, 'public', 'CREATE') OR
     has_table_privilege(role_oid, 'public."AuditLog"', 'UPDATE') OR
     has_any_column_privilege(role_oid, 'public."AuditLog"', 'UPDATE') OR
     has_table_privilege(role_oid, 'public."AuditLog"', 'DELETE') OR
     has_table_privilege(role_oid, 'public."AuditLog"', 'TRUNCATE') OR
     has_table_privilege(role_oid, 'public."AuditLog"', 'TRIGGER') OR
     has_table_privilege(role_oid, 'public."FolioAdjustment"', 'UPDATE') OR
     has_any_column_privilege(role_oid, 'public."FolioAdjustment"', 'UPDATE') OR
     EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname IN ('FolioAdjustment','FolioFinancialMode','FolioCorrectionCapacity')
         AND (has_table_privilege(role_oid, c.oid, 'DELETE') OR
              has_table_privilege(role_oid, c.oid, 'TRUNCATE') OR
              has_table_privilege(role_oid, c.oid, 'TRIGGER'))) OR
     EXISTS (SELECT 1 FROM pg_attribute a
       WHERE a.attrelid = 'public."_prisma_migrations"'::regclass
         AND a.attnum > 0 AND NOT a.attisdropped
         AND a.attname NOT IN ('migration_name','checksum','finished_at','rolled_back_at')
         AND has_column_privilege(role_oid, a.attrelid, a.attname, 'SELECT')) OR
     has_any_column_privilege(role_oid, 'public."_prisma_migrations"', 'INSERT') OR
     has_any_column_privilege(role_oid, 'public."_prisma_migrations"', 'UPDATE') OR
     has_table_privilege(role_oid, 'public."_prisma_migrations"', 'SELECT') OR
     has_table_privilege(role_oid, 'public."_prisma_migrations"', 'INSERT') OR
     has_table_privilege(role_oid, 'public."_prisma_migrations"', 'UPDATE') OR
     has_table_privilege(role_oid, 'public."_prisma_migrations"', 'DELETE') OR
     has_table_privilege(role_oid, 'public."_prisma_migrations"', 'TRUNCATE') OR
     EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prosecdef AND has_function_privilege(role_oid, p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'Existing PUBLIC grants or security-definer functions make the proposed role unsafe; review without changing grants automatically';
  END IF;
END
$verify$;
COMMIT;
