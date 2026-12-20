export type BillingInterval = 'monthly' | 'yearly';
export type BillingCurrency = 'KES' | 'USD';

export interface SelectedPricingPlan {
  bandId: string;
  roomBand: string;
  suggestedRoomCount: string;
  interval: BillingInterval;
  currency: BillingCurrency;
  priceSummary: string;
}

export interface PricingBand {
  id: string;
  minRooms: number;
  maxRooms: number | null;
  roomBand: string;
  audience: string;
  maxRoomsLabel: string;
  maxStaffLabel: string;
  monthlyPriceKsh: number | null;
  yearlyPriceKsh: number | null;
  monthlyPriceUsd: number | null;
  yearlyPriceUsd: number | null;
  isPopular?: boolean;
  isCustomQuote?: boolean;
  ctaType: 'trial' | 'sales';
  ctaLabel: string;
}

export const coreIncludedModules: readonly string[] = [
  'Reservations & Front Desk',
  'Guest Folios & Recorded Payments',
  'Housekeeping Readiness Board',
  'Restaurant POS (Pay Now & Room Charge)',
  'Inventory, Recipes, Purchases & Wastage',
  'Maintenance Ticketing & Room Holds',
  'Property Expenses & Operational Reports',
  'Role-Based Staff Access & Audit Trail',
];

export const pricingConfig = {
  heading: 'Predictable pricing scaled by your active room count.',
  subheading:
    'Every room band unlocks all 8 operational modules from day one—no core features held back on smaller tiers. Request a guided demo to activate your 30-day free trial.',
  annualNote: 'Annual billing gives 2 months free (pay for 10 months).',
  approvalNotice:
    'Transparent room-band pricing in KSh or USD. Displayed rates exclude applicable local taxes; custom group agreements for 201+ rooms are tailored during your walkthrough.',
  bands: [
    {
      id: 'band-1-10',
      minRooms: 1,
      maxRooms: 10,
      roomBand: '1–10 rooms',
      audience: 'For boutique properties, B&Bs, and small lodges.',
      maxRoomsLabel: 'Up to 10 rooms',
      maxStaffLabel: 'Up to 10 staff accounts',
      monthlyPriceKsh: 3500,
      yearlyPriceKsh: 35000,
      monthlyPriceUsd: 28,
      yearlyPriceUsd: 280,
      ctaType: 'trial',
      ctaLabel: 'Request a Demo',
    },
    {
      id: 'band-11-25',
      minRooms: 11,
      maxRooms: 25,
      roomBand: '11–25 rooms',
      audience: 'For independent hotels, guest houses, and safari camps.',
      maxRoomsLabel: 'Up to 25 rooms',
      maxStaffLabel: 'Up to 25 staff accounts',
      monthlyPriceKsh: 6500,
      yearlyPriceKsh: 65000,
      monthlyPriceUsd: 52,
      yearlyPriceUsd: 520,
      isPopular: true,
      ctaType: 'trial',
      ctaLabel: 'Request a Demo',
    },
    {
      id: 'band-26-50',
      minRooms: 26,
      maxRooms: 50,
      roomBand: '26–50 rooms',
      audience: 'For commercial hotels, town lodges, and resort wings.',
      maxRoomsLabel: 'Up to 50 rooms',
      maxStaffLabel: 'Up to 50 staff accounts',
      monthlyPriceKsh: 11000,
      yearlyPriceKsh: 110000,
      monthlyPriceUsd: 88,
      yearlyPriceUsd: 880,
      ctaType: 'trial',
      ctaLabel: 'Request a Demo',
    },
    {
      id: 'band-51-100',
      minRooms: 51,
      maxRooms: 100,
      roomBand: '51–100 rooms',
      audience: 'For full-service hotels, conference venues, and large lodges.',
      maxRoomsLabel: 'Up to 100 rooms',
      maxStaffLabel: 'Up to 100 staff accounts',
      monthlyPriceKsh: 18500,
      yearlyPriceKsh: 185000,
      monthlyPriceUsd: 148,
      yearlyPriceUsd: 1480,
      ctaType: 'trial',
      ctaLabel: 'Request a Demo',
    },
    {
      id: 'band-101-200',
      minRooms: 101,
      maxRooms: 200,
      roomBand: '101–200 rooms',
      audience: 'For resorts, club hotels, and major hospitality establishments.',
      maxRoomsLabel: 'Up to 200 rooms',
      maxStaffLabel: 'Up to 200 staff accounts',
      monthlyPriceKsh: 28000,
      yearlyPriceKsh: 280000,
      monthlyPriceUsd: 224,
      yearlyPriceUsd: 2240,
      ctaType: 'trial',
      ctaLabel: 'Request a Demo',
    },
    {
      id: 'band-201-plus',
      minRooms: 201,
      maxRooms: null,
      roomBand: '201+ rooms',
      audience: 'For large hotel complexes, multi-property groups, and chains.',
      maxRoomsLabel: '201+ active rooms',
      maxStaffLabel: 'Unlimited staff accounts',
      monthlyPriceKsh: null,
      yearlyPriceKsh: null,
      monthlyPriceUsd: null,
      yearlyPriceUsd: null,
      isCustomQuote: true,
      ctaType: 'sales',
      ctaLabel: 'Contact Sales',
    },
  ] satisfies PricingBand[],
} as const;

export function getBandIdForRooms(roomCount: number): string {
  const count = Math.max(1, Math.floor(roomCount));
  if (count <= 10) return 'band-1-10';
  if (count <= 25) return 'band-11-25';
  if (count <= 50) return 'band-26-50';
  if (count <= 100) return 'band-51-100';
  if (count <= 200) return 'band-101-200';
  return 'band-201-plus';
}

export function formatBandPrice(
  band: PricingBand,
  interval: BillingInterval,
  currency: BillingCurrency
): { display: string; unit: string | null; equivalentMonthly: string | null } {
  if (band.isCustomQuote) {
    return {
      display: 'Custom quote',
      unit: null,
      equivalentMonthly: null,
    };
  }

  const amount =
    currency === 'KES'
      ? interval === 'yearly'
        ? band.yearlyPriceKsh
        : band.monthlyPriceKsh
      : interval === 'yearly'
        ? band.yearlyPriceUsd
        : band.monthlyPriceUsd;

  const prefix = currency === 'KES' ? 'KSh ' : '$';
  const formatted = amount !== null ? `${prefix}${amount.toLocaleString('en-US')}` : 'Custom quote';

  if (interval === 'yearly' && amount !== null) {
    const monthlySource = currency === 'KES' ? band.monthlyPriceKsh : band.monthlyPriceUsd;
    const equiv = Math.round((amount / 12) * 100) / 100;
    const equivFormatted = `${prefix}${equiv.toLocaleString('en-US', {
      minimumFractionDigits: equiv % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}/mo effective`;
    const saved = monthlySource !== null ? monthlySource * 12 - amount : 0;
    const savedText = saved > 0 ? ` · Save ${prefix}${saved.toLocaleString('en-US')}` : '';
    return {
      display: formatted,
      unit: '/ year',
      equivalentMonthly: `${equivFormatted}${savedText}`,
    };
  }

  return {
    display: formatted,
    unit: '/ month',
    equivalentMonthly: null,
  };
}
