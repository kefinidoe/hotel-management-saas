import {
  formatBandPrice,
  type BillingCurrency,
  type BillingInterval,
  type PricingBand,
} from '../config/pricing';
import { siteConfig } from '../config/site';
import { ContactSalesCTA } from './ContactSalesCTA';
import { TrialCTA } from './TrialCTA';

interface PricingCardProps {
  band: PricingBand;
  interval: BillingInterval;
  currency: BillingCurrency;
  isRecommendedMatch?: boolean;
}

export function PricingCard({
  band,
  interval,
  currency,
  isRecommendedMatch = false,
}: PricingCardProps) {
  const isPopular = Boolean(band.isPopular);
  const isCustomQuote = Boolean(band.isCustomQuote);
  const price = formatBandPrice(band, interval, currency);

  return (
    <article
      className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border p-6 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] sm:p-7 ${
        isPopular
          ? 'border-[#14263D] bg-[#14263D] text-white shadow-[0_24px_48px_-20px_rgba(9,19,33,0.55)] hover:-translate-y-1'
          : isCustomQuote
            ? 'border-[#C6BEB0] bg-[#ECE7DC] text-[#1E293B] shadow-[0_14px_28px_-18px_rgba(20,38,61,0.18)] hover:-translate-y-1 hover:border-[#168C83]'
            : 'border-[#DCD7CC] bg-[#FAF8F4] text-[#1E293B] shadow-[0_14px_28px_-18px_rgba(20,38,61,0.14)] hover:-translate-y-1 hover:border-[#168C83]'
      } ${isRecommendedMatch ? 'ring-2 ring-[#168C83] ring-offset-2 ring-offset-[#E7F2EF]' : ''}`}
    >
      {isPopular && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#168C83] via-[#20A99B] to-[#C49A55]"
        />
      )}

      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className={`text-base font-semibold ${isPopular ? 'text-white' : 'text-[#14263D]'}`}>
            {band.roomBand}
          </h3>

          <span
            className={`text-xs font-semibold tracking-wide ${
              isRecommendedMatch
                ? isPopular
                  ? 'text-[#8DDED2]'
                  : 'text-[#116E68]'
                : isPopular
                  ? 'text-[#D7BA83]'
                  : isCustomQuote
                    ? 'text-[#116E68]'
                    : 'text-[#556375]'
            }`}
          >
            {isRecommendedMatch
              ? 'Matches your room count'
              : isPopular
                ? 'Popular'
                : isCustomQuote
                  ? 'Tailored quote'
                  : 'All modules included'}
          </span>
        </div>

        <div
          className={`mt-5 border-b pb-5 ${isPopular ? 'border-white/15' : 'border-[#DCD7CC]'}`}
        >
          <div className="flex items-baseline gap-1.5">
            <span
              className={`font-display text-3xl font-semibold tracking-tight tabular-nums ${
                isPopular ? 'text-white' : 'text-[#14263D]'
              }`}
            >
              {price.display}
            </span>
            {price.unit && (
              <span
                className={`text-sm font-medium ${isPopular ? 'text-white/75' : 'text-[#556375]'}`}
              >
                {price.unit}
              </span>
            )}
          </div>
          {price.equivalentMonthly && (
            <p
              className={`mt-1.5 font-mono text-xs tabular-nums ${
                isPopular ? 'text-[#8DDED2]' : 'text-[#116E68]'
              }`}
            >
              {price.equivalentMonthly}
            </p>
          )}
        </div>

        <p
          className={`mt-4 min-h-[44px] text-sm leading-relaxed ${
            isPopular ? 'text-white/80' : 'text-[#556375]'
          }`}
        >
          {band.audience}
        </p>

        <dl
          className={`mt-4 space-y-1.5 border-t pt-3.5 text-xs ${
            isPopular ? 'border-white/15 text-white/80' : 'border-[#DCD7CC] text-[#556375]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <dt>Active capacity</dt>
            <dd
              className={`font-mono font-medium tabular-nums ${
                isPopular ? 'text-white' : 'text-[#14263D]'
              }`}
            >
              {band.maxRoomsLabel}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt>Team access</dt>
            <dd
              className={`font-mono font-medium tabular-nums ${
                isPopular ? 'text-white' : 'text-[#14263D]'
              }`}
            >
              {band.maxStaffLabel}
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-6 space-y-2.5 pt-2">
        {band.ctaType === 'trial' ? (
          siteConfig.routes.startFreeTrial ? (
            <TrialCTA
              label={band.ctaLabel}
              variant={isPopular ? 'light' : 'secondary'}
              className="w-full"
            />
          ) : (
            <a
              href="#demo"
              className={
                isPopular
                  ? "group inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#168C83] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_20px_-6px_rgba(22,140,131,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:bg-[#20A99B] hover:shadow-lg active:translate-y-0 whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  : "group lp-btn-secondary w-full"
              }
            >
              <span>{band.ctaLabel}</span>
            </a>
          )
        ) : (
          <>
            <ContactSalesCTA label={band.ctaLabel} variant="secondary" className="w-full" />
            {!siteConfig.isContactSalesConfigured && (
              <p className="text-center text-xs text-[#556375]">Sales channel pending configuration</p>
            )}
          </>
        )}
      </div>
    </article>
  );
}
