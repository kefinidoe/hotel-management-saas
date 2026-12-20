import { ArrowRight } from 'lucide-react';
import { siteConfig } from '../config/site';

interface ContactSalesCTAProps {
  label?: string;
  variant?: 'primary' | 'secondary' | 'light';
  className?: string;
  subject?: string;
  onSelect?: () => void;
}

export function ContactSalesCTA({
  label = 'Contact Sales',
  variant = 'secondary',
  className = '',
  subject,
  onSelect,
}: ContactSalesCTAProps) {
  const href =
    !siteConfig.salesUrl && subject && siteConfig.contactEmail
      ? `mailto:${siteConfig.contactEmail}?subject=${encodeURIComponent(subject)}`
      : siteConfig.contactSalesHref;

  if (href) {
    const isExternalHttp = href.startsWith('http://') || href.startsWith('https://');
    const enabledClass =
      variant === 'primary'
        ? 'group lp-btn-primary'
        : variant === 'light'
          ? 'group inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/25 bg-[#192E49] px-5 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:border-[#20A99B]/60 hover:bg-[#168C83] active:translate-y-0 whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'
          : 'group lp-btn-secondary';

    return (
      <a
        href={href}
        onClick={onSelect}
        {...(isExternalHttp ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        className={`${enabledClass} ${className}`.trim()}
      >
        <span>{label}</span>
        <ArrowRight
          className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </a>
    );
  }

  const disabledClass =
    variant === 'light'
      ? 'inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/20 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white/70 cursor-not-allowed whitespace-nowrap'
      : 'inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#DCD7CC] bg-[#EAE5DA] px-6 py-2.5 text-sm font-semibold text-[#556375] cursor-not-allowed whitespace-nowrap';

  return (
    <button
      type="button"
      disabled
      aria-disabled="true"
      title="Contact Sales activates once a verified sales email, URL, or enquiry destination is configured"
      className={`${disabledClass} ${className}`.trim()}
    >
      {label}
    </button>
  );
}
