-- Subscription notification outbox. Application delivery remains disabled by default.
-- Review locking, rollout, tenant recipient policy and recovery before deployment.
CREATE UNIQUE INDEX "Subscription_id_hotelId_outbox_key" ON "Subscription" ("id", "hotelId");
CREATE TABLE "SubscriptionNotificationOutbox" (
  "id" TEXT PRIMARY KEY,
  "hotelId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "eventType" TEXT NOT NULL CHECK ("eventType" IN ('TRIAL_REMINDER','TRIAL_EXPIRED','PAID_REMINDER','PAID_EXPIRED','PAYMENT_CONFIRMED')),
  "recipientKind" TEXT NOT NULL CHECK ("recipientKind" IN ('OWNER','ADMIN')),
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "scheduledAt" TIMESTAMP(3) NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("state" IN ('PENDING','CLAIMED','ACCEPTED','UNKNOWN','CANCELLED')),
  "claimToken" TEXT,
  "claimedAt" TIMESTAMP(3),
  "providerId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubscriptionNotificationOutbox_event_unique" UNIQUE ("subscriptionId", "eventKey", "recipientKind"),
  CONSTRAINT "SubscriptionNotificationOutbox_tenant_fk" FOREIGN KEY ("subscriptionId", "hotelId") REFERENCES "Subscription" ("id", "hotelId") ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT "SubscriptionNotificationOutbox_claim_consistency" CHECK (
    ("state" = 'CLAIMED' AND "claimToken" IS NOT NULL AND "claimedAt" IS NOT NULL)
    OR ("state" <> 'CLAIMED' AND "claimToken" IS NULL AND "claimedAt" IS NULL)
  ),
  CONSTRAINT "SubscriptionNotificationOutbox_accepted_id" CHECK ("state" <> 'ACCEPTED' OR ("providerId" IS NOT NULL AND length(trim("providerId")) > 0))
);
CREATE INDEX "SubscriptionNotificationOutbox_due_idx" ON "SubscriptionNotificationOutbox" ("scheduledAt") WHERE "state" = 'PENDING';
CREATE INDEX "SubscriptionNotificationOutbox_hotelId_idx" ON "SubscriptionNotificationOutbox" ("hotelId");

-- No browser/API role may read or mutate billing events. Server roles need a
-- separately reviewed grant and policy; table owners/BYPASSRLS bypass RLS.
ALTER TABLE "SubscriptionNotificationOutbox" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "SubscriptionNotificationOutbox" FROM PUBLIC;
DO $security$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "SubscriptionNotificationOutbox" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "SubscriptionNotificationOutbox" FROM authenticated;
  END IF;
END
$security$;
