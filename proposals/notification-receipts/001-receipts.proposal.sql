-- PROPOSAL ONLY — DO NOT EXECUTE without independent review and explicit authorization.
-- Outside prisma/migrations so normal migration tools do not apply it.
CREATE UNIQUE INDEX "Notification_id_hotelId_key" ON "Notification" ("id", "hotelId");
CREATE TABLE "NotificationReceipt" (
  "notificationId" TEXT NOT NULL,
  "hotelId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationReceipt_pkey" PRIMARY KEY ("notificationId", "userId"),
  CONSTRAINT "NotificationReceipt_notificationId_hotelId_fkey" FOREIGN KEY ("notificationId", "hotelId") REFERENCES "Notification" ("id", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "NotificationReceipt_userId_hotelId_fkey" FOREIGN KEY ("userId", "hotelId") REFERENCES "HotelMembership" ("userId", "hotelId") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "NotificationReceipt_hotelId_userId_idx" ON "NotificationReceipt" ("hotelId", "userId");
