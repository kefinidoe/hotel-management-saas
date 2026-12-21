import { useState } from 'react';
import { Check } from 'lucide-react';
import {
  coreIncludedModules,
  formatBandPrice,
  getBandIdForRooms,
  pricingConfig,
  type BillingCurrency,
  type BillingInterval,
  type PricingBand,
  type SelectedPricingPlan,
} from '../config/pricing';
import { PricingCard } from './PricingCard';

interface PricingSectionProps {
  onSelectBand?: (plan: SelectedPricingPlan) => void;
}

function getSuggestedRoomsForBand(band: PricingBand): string {
  if (band.maxRooms === null) {
    return String(Math.max(band.minRooms, 220));
  }
  return String(Math.round((band.minRooms + band.maxRooms) / 2));
}

export function PricingSection({ onSelectBand }: PricingSectionProps = {}) {
  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [currency, setCurrency] = useState<BillingCurrency>('KES');
  const [roomInput, setRoomInput] = useState<string>('18');

  const parsedRooms = Number(roomInput);
  const hasValidRooms =
    roomInput.trim() !== '' && Number.isFinite(parsedRooms) && parsedRooms >= 1;
  const matchedBandId = hasValidRooms ? getBandIdForRooms(parsedRooms) : null;
  const matchedBand = matchedBandId
    ? pricingConfig.bands.find((b) => b.id === matchedBandId) ?? null
    : null;

  function handleSelectBand(band: PricingBand) {
    if (!onSelectBand) return;
    const price = formatBandPrice(band, interval, currency);
    const suggestedRoomCount =
      hasValidRooms && matchedBandId === band.id
        ? String(Math.floor(parsedRooms))
        : getSuggestedRoomsForBand(band);
    const priceSummary = price.unit ? `${price.display} ${price.unit}` : price.display;

    onSelectBand({
      bandId: band.id,
      roomBand: band.roomBand,
      suggestedRoomCount,
      interval,
      currency,
      priceSummary,
    });
  }

  return (
    <section
      id="pricing"
      aria-labelledby="pricing-heading"
      className="scroll-mt-20 border-b border-[#CDE9E5] bg-[#E7F2EF] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold tracking-wide text-[#116E68]">Pricing</p>
          <h2
            id="pricing-heading"
            className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] sm:text-3xl lg:text-4xl"
          >
            Predictable pricing scaled by{' '}
            <em className="font-display italic font-medium text-[#116E68]">
              your active room count.
            </em>
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[#556375]">
            {pricingConfig.subheading}
          </p>
        </div>

        {/* Interactive Billing Interval, Currency & Room Band Finder */}
        <div className="mt-10 flex flex-col items-stretch justify-between gap-4 rounded-2xl border border-[#14263D] bg-[#14263D] p-4 text-white shadow-[0_18px_36px_-18px_rgba(20,38,61,0.5)] sm:flex-row sm:items-center sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="pricing-room-finder" className="text-xs font-semibold text-white">
              Estimate by property size:
            </label>
            <div className="inline-flex items-center gap-2">
              <input
                id="pricing-room-finder"
                type="number"
                min={1}
                max={2000}
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                className="min-h-[38px] w-20 rounded-lg border border-white/20 bg-[#091321] px-2.5 py-1.5 font-mono text-xs font-semibold text-white tabular-nums focus:border-[#20A99B] focus:outline-none"
              />
              <span className="text-xs text-white/80">
                active rooms
                {matchedBand ? (
                  <>
                    {' '}
                    ·{' '}
                    <strong className="font-semibold text-[#D7BA83]">
                      {matchedBand.roomBand}
                    </strong>
                  </>
                ) : null}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Billing interval"
              className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-[#091321] p-1"
            >
              <button
                type="button"
                onClick={() => setInterval('monthly')}
                aria-pressed={interval === 'monthly'}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                  interval === 'monthly'
                    ? 'bg-[#168C83] text-white shadow-sm'
                    : 'bg-[#1A304C] text-white/80 hover:bg-[#234268] hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setInterval('yearly')}
                aria-pressed={interval === 'yearly'}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                  interval === 'yearly'
                    ? 'bg-[#168C83] text-white shadow-sm'
                    : 'bg-[#1A304C] text-white/80 hover:bg-[#234268] hover:text-white'
                }`}
              >
                Annual · 2 months free
              </button>
            </div>

            <div
              role="group"
              aria-label="Billing currency"
              className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-[#091321] p-1"
            >
              <button
                type="button"
                onClick={() => setCurrency('KES')}
                aria-pressed={currency === 'KES'}
                className={`cursor-pointer rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                  currency === 'KES'
                    ? 'bg-[#C49A55] text-[#091321] shadow-sm'
                    : 'bg-[#1A304C] text-white/80 hover:bg-[#234268] hover:text-white'
                }`}
              >
                KSh
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                aria-pressed={currency === 'USD'}
                className={`cursor-pointer rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition-all duration-150 whitespace-nowrap ${
                  currency === 'USD'
                    ? 'bg-[#C49A55] text-[#091321] shadow-sm'
                    : 'bg-[#1A304C] text-white/80 hover:bg-[#234268] hover:text-white'
                }`}
              >
                USD
              </button>
            </div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {pricingConfig.bands.map((band) => (
            <PricingCard
              key={band.id}
              band={band}
              interval={interval}
              currency={currency}
              isRecommendedMatch={matchedBandId === band.id}
              onSelectBand={() => handleSelectBand(band)}
            />
          ))}
        </div>

        {/* All 8 Core Modules Included Breakdown */}
        <div className="mt-10 rounded-2xl border border-[#C6DCD7] bg-[#FAF8F4] p-6 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
            <h3 className="text-sm font-semibold text-[#14263D]">
              Every room band includes all 8 core operational modules
            </h3>
            <span className="text-xs font-medium text-[#116E68]">{pricingConfig.annualNote}</span>
          </div>

          <ul className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {coreIncludedModules.map((mod) => (
              <li key={mod} className="flex items-start gap-2 text-xs text-[#1E293B]">
                <Check
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#168C83]"
                  aria-hidden="true"
                />
                <span>{mod}</span>
              </li>
            ))}
          </ul>

          <div className="mt-5 border-t border-[#DCD7CC] pt-4 text-xs leading-relaxed text-[#556375]">
            <span className="font-semibold text-[#14263D]">Commercial notice:</span>{' '}
            {pricingConfig.approvalNotice} Subscription band selection and 30-day trial setup are
            handled inside the Imarisha Lodge System onboarding and subscription workflow. Hotels may record
            daily operations in their local currency while subscriptions are billed in KES or USD.
          </div>
        </div>
      </div>
    </section>
  );
}
