import Decimal from "decimal.js";
import { roundMoneyDecimal } from "@/lib/billing";

export type SnapshotForExtension = {
  pricingModel: string;
  nights?: number;
  nightlyRate?: Decimal.Value;
  roomTotal?: Decimal.Value;
  adjustmentsTotal?: Decimal.Value;
  mealsTotal?: Decimal.Value;
  breakdown?: unknown;
};

export type ExtensionAddonLine = {
  type: "OTHER_SERVICE";
  label: string;
  nightlyRate: number;
};

export type ResolvedExtensionPricing =
  | {
      ok: true;
      pricingModel: "MODULAR_PRICING" | "CUSTOM_RATE_RULES";
      roomNightlyRate: number;
      mealNightlyRate: number;
      mealLabel: string | null;
      totalNightlyRate: number;
      addons: ExtensionAddonLine[];
    }
  | {
      ok: false;
      code: "MULTI_ROOM_EXTENSION_UNAVAILABLE" | "INVALID_SNAPSHOT_BREAKDOWN";
      message: string;
    };

export function isModularOrDynamicModel(
  pricingModel: string | null | undefined
): pricingModel is "MODULAR_PRICING" | "CUSTOM_RATE_RULES" {
  return pricingModel === "MODULAR_PRICING" || pricingModel === "CUSTOM_RATE_RULES";
}

function toFiniteNonNegativeDecimal(value: unknown): Decimal | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  try {
    const parsed = new Decimal(value);
    if (!parsed.isFinite() || parsed.isNegative()) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Derive exact per-night extension pricing from a reservation's frozen
 * MODULAR_PRICING or CUSTOM_RATE_RULES snapshot. Never reads live hotel rates,
 * so extending a stay always honours the rate agreed at booking.
 */
export function resolveSnapshotExtensionRates(
  snapshot: SnapshotForExtension,
  roomCount: number
): ResolvedExtensionPricing {
  if (!isModularOrDynamicModel(snapshot.pricingModel)) {
    return {
      ok: false,
      code: "INVALID_SNAPSHOT_BREAKDOWN",
      message: "Snapshot pricing model does not use modular or dynamic extension rules.",
    };
  }

  if (roomCount !== 1) {
    return {
      ok: false,
      code: "MULTI_ROOM_EXTENSION_UNAVAILABLE",
      message:
        "Multi-room modular or dynamic-rule stays cannot be extended automatically; please contact a manager.",
    };
  }

  const rawLines =
    snapshot.breakdown &&
    typeof snapshot.breakdown === "object" &&
    !Array.isArray(snapshot.breakdown) &&
    Array.isArray((snapshot.breakdown as { lines?: unknown }).lines)
      ? ((snapshot.breakdown as { lines: unknown[] }).lines as Array<Record<string, unknown>>)
      : null;

  if (!rawLines || rawLines.length === 0) {
    return {
      ok: false,
      code: "INVALID_SNAPSHOT_BREAKDOWN",
      message:
        "The frozen price breakdown for this stay is incomplete. Ask a manager to review it before extending.",
    };
  }

  let hasRoomLine = false;
  let roomNightlyDecimal = new Decimal(0);
  let mealNightlyDecimal = new Decimal(0);
  const mealLabels: string[] = [];

  for (const line of rawLines) {
    if (!line || typeof line !== "object" || Array.isArray(line)) {
      return {
        ok: false,
        code: "INVALID_SNAPSHOT_BREAKDOWN",
        message:
          "The frozen price breakdown for this stay is invalid. Ask a manager to review it before extending.",
      };
    }

    const kind = typeof line.kind === "string" ? line.kind : "";
    const label = typeof line.label === "string" ? line.label.trim() : "";

    // One-time booking discounts and tax-included memo lines do not repeat per extended night.
    if (kind === "DISCOUNT") continue;

    if (kind === "ROOM") {
      const unitPrice = toFiniteNonNegativeDecimal(line.unitPrice);
      if (!unitPrice) {
        return {
          ok: false,
          code: "INVALID_SNAPSHOT_BREAKDOWN",
          message:
            "The agreed room rate in the frozen price breakdown is invalid. Ask a manager to review it.",
        };
      }
      hasRoomLine = true;
      roomNightlyDecimal = roomNightlyDecimal.plus(unitPrice);
      continue;
    }

    if (kind === "ADJUSTMENT") {
      const unitPrice = toFiniteNonNegativeDecimal(line.unitPrice);
      if (!unitPrice) {
        return {
          ok: false,
          code: "INVALID_SNAPSHOT_BREAKDOWN",
          message:
            "An occupancy adjustment in the frozen price breakdown is invalid. Ask a manager to review it.",
        };
      }
      // Matches lib/stay-service.ts: ROOM + ADJUSTMENT combine into the ROOM_CHARGE line.
      roomNightlyDecimal = roomNightlyDecimal.plus(unitPrice);
      continue;
    }

    if (kind === "MEAL_PLAN") {
      const unitPrice = toFiniteNonNegativeDecimal(line.unitPrice);
      if (!unitPrice) {
        return {
          ok: false,
          code: "INVALID_SNAPSHOT_BREAKDOWN",
          message:
            "The agreed meal plan rate in the frozen price breakdown is invalid. Ask a manager to review it.",
        };
      }
      if (unitPrice.gt(0)) {
        mealNightlyDecimal = mealNightlyDecimal.plus(unitPrice);
        mealLabels.push(label || "Meal plan");
      }
      continue;
    }

    // Reject unknown line kinds rather than silently undercharging an unrecognised recurring fee.
    return {
      ok: false,
      code: "INVALID_SNAPSHOT_BREAKDOWN",
      message:
        "This stay contains an unrecognised pricing line and cannot be extended automatically; please contact a manager.",
    };
  }

  if (!hasRoomLine) {
    return {
      ok: false,
      code: "INVALID_SNAPSHOT_BREAKDOWN",
      message:
        "The frozen price breakdown is missing its room charge line. Ask a manager to review it before extending.",
    };
  }

  const roomNightlyRate = roundMoneyDecimal(roomNightlyDecimal).toNumber();
  const mealNightlyRate = roundMoneyDecimal(mealNightlyDecimal).toNumber();
  const totalNightlyRate = roundMoneyDecimal(roomNightlyDecimal.plus(mealNightlyDecimal)).toNumber();
  const mealLabel = mealLabels.length > 0 ? Array.from(new Set(mealLabels)).join(" + ") : null;

  const addons: ExtensionAddonLine[] =
    mealNightlyRate > 0
      ? [
          {
            type: "OTHER_SERVICE",
            label: mealLabel || "Meal plan",
            nightlyRate: mealNightlyRate,
          },
        ]
      : [];

  return {
    ok: true,
    pricingModel: snapshot.pricingModel,
    roomNightlyRate,
    mealNightlyRate,
    mealLabel,
    totalNightlyRate,
    addons,
  };
}
