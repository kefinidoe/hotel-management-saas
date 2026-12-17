import { ArrowRight } from 'lucide-react';
import { siteConfig } from '../config/site';

interface TrialCTAProps {
  label?: string;
  variant?: 'primary' | 'secondary' | 'light' | 'hero' | 'compact';
  className?: string;
  onClick?: () => void;
}

const variantClasses: Record<
  NonNullable<TrialCTAProps['variant']>,
  { enabled: string; disabled: string; isHeroCircle?: boolean }
> = {
  primary: {
    enabled: 'group lp-btn-primary',
    disabled:
      'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#DCD7CC] bg-[#E2DDD2] px-6 py-2.5 text-sm font-semibold text-[#556375] cursor-not-allowed whitespace-nowrap shrink-0',
  },
  secondary: {
    enabled: 'group lp-btn-secondary',
    disabled:
      'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#DCD7CC] bg-[#EAE5DA] px-6 py-2.5 text-sm font-semibold text-[#556375] cursor-not-allowed whitespace-nowrap shrink-0',
  },
  light: {
    enabled:
      'group inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#168C83] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_20px_-6px_rgba(22,140,131,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:bg-[#20A99B] hover:shadow-lg active:translate-y-0 whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
    disabled:
      'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/12 px-5 py-2.5 text-sm font-semibold text-white/75 cursor-not-allowed whitespace-nowrap shrink-0',
  },
  hero: {
    enabled: 'group lp-btn-hero-primary',
    disabled:
      'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-white/20 bg-white/12 px-6 py-2.5 text-sm font-semibold text-white/75 cursor-not-allowed whitespace-nowrap shrink-0',
    isHeroCircle: true,
  },
  compact: {
    enabled:
      'group inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#168C83] px-4 py-2 text-sm font-semibold text-white shadow-[0_6px_16px_-6px_rgba(22,140,131,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:bg-[#20A99B] active:translate-y-0 whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]',
    disabled:
      'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#DCD7CC] bg-[#E2DDD2] px-4 py-2 text-sm font-semibold text-[#556375] cursor-not-allowed whitespace-nowrap shrink-0',
  },
};

export function TrialCTA({
  label = 'Start Free Trial',
  variant = 'primary',
  className = '',
  onClick,
}: TrialCTAProps) {
  const trialHref = siteConfig.routes.startFreeTrial;
  const styles = variantClasses[variant];

  if (trialHref) {
    return (
      <a
        href={trialHref}
        onClick={onClick}
        className={`${styles.enabled} ${className}`.trim()}
      >
        <span>{label}</span>
        {styles.isHeroCircle ? (
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#14263D] transition-transform duration-200 group-hover:translate-x-0.5">
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        ) : (
          <ArrowRight
            className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        )}
      </a>
    );
  }

  return (
    <button
      type="button"
      disabled
      aria-disabled="true"
      title="Online self-serve trial registration is opening soon"
      className={`${styles.disabled} ${className}`.trim()}
    >
      <span>{label}</span>
    </button>
  );
}
