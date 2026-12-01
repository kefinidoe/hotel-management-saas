import type { Prisma } from "@prisma/client";
import { PricingUnavailableError } from "./errors";

// Native Prisma may decode PostgreSQL numeric NaN as zero. These checks must
// run in the same transaction snapshot as the configuration reads. They are
// scoped application defenses, not constraints on old or direct writers.
async function checked(query: Promise<Array<{ invalid: boolean }>>) {
  let rows: Array<{ invalid: boolean }>;
  try { rows = await query; }
  catch (error) { throw new PricingUnavailableError("PRICING_CONFIG_UNREADABLE", "Could not inspect persisted pricing numbers.", undefined, { cause: error }); }
  if (rows.length !== 1 || rows[0].invalid !== false) throw new PricingUnavailableError("PRICING_CONFIG_INVALID", "Non-finite persisted pricing value.", "Pricing contains invalid values. Contact an administrator before quoting or booking.");
}

export function assertConfiguredPricingNumbers(tx: Prisma.TransactionClient, hotelId: string) {
  return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "RoomType" WHERE "hotelId"=${hotelId} AND "baseRate"::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "RoomTypeOccupancy" WHERE "hotelId"=${hotelId} AND "nightlyRate"::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "MealPlanConfig" WHERE "hotelId"=${hotelId} AND charge::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "RateAdjustment" WHERE "hotelId"=${hotelId} AND amount::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "ExtraBedRule" WHERE "hotelId"=${hotelId} AND ("nightlyRate"::text IN ('NaN','Infinity','-Infinity') OR "childRate"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "ChildPricingRule" WHERE "hotelId"=${hotelId} AND amount::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "TaxRule" WHERE "hotelId"=${hotelId} AND amount::text IN ('NaN','Infinity','-Infinity')
    ) AS invalid
  `);
}

export function assertModularPricingNumbers(tx: Prisma.TransactionClient, hotelId: string, roomTypeId: string, mealPlan: string) {
  return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "RoomType" WHERE "hotelId"=${hotelId} AND id=${roomTypeId} AND ("baseRate"::text IN ('NaN','Infinity','-Infinity') OR "extraAdultFee"::text IN ('NaN','Infinity','-Infinity'))
      UNION ALL SELECT 1 FROM "HotelMealPricing" WHERE "hotelId"=${hotelId} AND "mealPlan"::text=${mealPlan} AND ("adultSurcharge"::text IN ('NaN','Infinity','-Infinity') OR "childSurcharge"::text IN ('NaN','Infinity','-Infinity'))
    ) AS invalid
  `);
}

export function assertCustomPricingNumbers(tx: Prisma.TransactionClient, hotelId: string, roomTypeId: string, mealId: string, occupancyId: string) {
  return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "RoomType" WHERE "hotelId"=${hotelId} AND id=${roomTypeId} AND "baseRate"::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "MealPlanRate" WHERE "hotelId"=${hotelId} AND id=${mealId} AND "pricePerNight"::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "OccupancyRateRule" WHERE "hotelId"=${hotelId} AND id=${occupancyId} AND ("surchargeAmount"::text IN ('NaN','Infinity','-Infinity') OR "extraAdultRate"::text IN ('NaN','Infinity','-Infinity'))
    ) AS invalid
  `);
}

// Called after the requested rate replacements, before choosing a headline rate.
export function assertRoomTypeRatesNumbers(tx: Prisma.TransactionClient, hotelId: string, roomTypeId: string) {
  return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM "RoomTypeOccupancy" WHERE "hotelId"=${hotelId} AND "roomTypeId"=${roomTypeId} AND "isActive"=true AND "nightlyRate"::text IN ('NaN','Infinity','-Infinity')) AS invalid
  `);
}

export function assertRoomTypeNumbers(tx: Prisma.TransactionClient, hotelId: string, id: string | null = null) {
  return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM "RoomType" WHERE "hotelId"=${hotelId} AND (${id}::text IS NULL OR id=${id}) AND ("baseRate"::text IN ('NaN','Infinity','-Infinity') OR "extraAdultFee"::text IN ('NaN','Infinity','-Infinity'))) AS invalid
  `);
}

// A specific post-write check preserves the ability to repair one rule at a
// time while ensuring a successful response never contains a coerced NaN.
export function assertPricingEntityNumbers(tx: Prisma.TransactionClient, hotelId: string, entity: string, id: string) {
  switch (entity) {
    case "meal-plans": return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`SELECT EXISTS (SELECT 1 FROM "MealPlanConfig" WHERE "hotelId"=${hotelId} AND id=${id} AND charge::text IN ('NaN','Infinity','-Infinity')) AS invalid`);
    case "adjustments": return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`SELECT EXISTS (SELECT 1 FROM "RateAdjustment" WHERE "hotelId"=${hotelId} AND id=${id} AND amount::text IN ('NaN','Infinity','-Infinity')) AS invalid`);
    case "extra-beds": return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`SELECT EXISTS (SELECT 1 FROM "ExtraBedRule" WHERE "hotelId"=${hotelId} AND id=${id} AND ("nightlyRate"::text IN ('NaN','Infinity','-Infinity') OR "childRate"::text IN ('NaN','Infinity','-Infinity'))) AS invalid`);
    case "child-rules": return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`SELECT EXISTS (SELECT 1 FROM "ChildPricingRule" WHERE "hotelId"=${hotelId} AND id=${id} AND amount::text IN ('NaN','Infinity','-Infinity')) AS invalid`);
    case "tax-rules": return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`SELECT EXISTS (SELECT 1 FROM "TaxRule" WHERE "hotelId"=${hotelId} AND id=${id} AND amount::text IN ('NaN','Infinity','-Infinity')) AS invalid`);
    default: return Promise.resolve();
  }
}

export function assertMealSettingsNumbers(tx: Prisma.TransactionClient, hotelId: string) {
  return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (SELECT 1 FROM "HotelMealPricing" WHERE "hotelId"=${hotelId} AND ("adultSurcharge"::text IN ('NaN','Infinity','-Infinity') OR "childSurcharge"::text IN ('NaN','Infinity','-Infinity'))) AS invalid
  `);
}

export function assertDynamicRulesNumbers(tx: Prisma.TransactionClient, hotelId: string, activeOnly: boolean) {
  return checked(tx.$queryRaw<Array<{ invalid: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM "MealPlanRate" WHERE "hotelId"=${hotelId} AND (NOT ${activeOnly}::boolean OR "isActive"=true) AND "pricePerNight"::text IN ('NaN','Infinity','-Infinity')
      UNION ALL SELECT 1 FROM "OccupancyRateRule" WHERE "hotelId"=${hotelId} AND (NOT ${activeOnly}::boolean OR "isActive"=true) AND ("surchargeAmount"::text IN ('NaN','Infinity','-Infinity') OR "extraAdultRate"::text IN ('NaN','Infinity','-Infinity'))
    ) AS invalid
  `);
}

// Participating pricing writers touch the hotel row after their advisory lock.
// A serializable reservation that began waiting before the write then fails its
// hotel FOR UPDATE instead of using its pre-wait snapshot. This is not a
// database-wide revision and does not protect unparticipating writers.
export async function markHotelPricingWrite(tx: Prisma.TransactionClient, hotelId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`UPDATE "Hotel" SET "updatedAt" = "updatedAt" WHERE id = ${hotelId} RETURNING id`;
  if (rows.length !== 1) throw new PricingUnavailableError("PRICING_CONFIG_UNREADABLE", "Hotel missing during pricing write.");
}
