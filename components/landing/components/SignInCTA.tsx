import { ArrowUpRight, LogIn } from 'lucide-react';
import { siteConfig } from '../config/site';

interface SignInCTAProps {
  variant?: 'navbar' | 'hero' | 'drawer' | 'footer';
  className?: string;
  onOpenModal?: () => void;
  onClick?: () => void;
}

export function SignInCTA({
  variant = 'navbar',
  className = '',
  onOpenModal,
  onClick,
}: SignInCTAProps) {
  const signInHref = siteConfig.routes.signIn;

  const isCompact = variant === 'navbar';
  const isFooter = variant === 'footer';
  const isDrawer = variant === 'drawer';

  const outerClasses = isFooter
    ? 'group relative inline-flex cursor-pointer items-center justify-center rounded-xl p-[1.5px] bg-gradient-to-r from-[#20A99B] via-[#D7BA83] to-[#3B82F6] shadow-[0_6px_18px_-6px_rgba(32,169,155,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-[0_12px_24px_-6px_rgba(215,186,131,0.55)] active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20A99B] whitespace-nowrap shrink-0'
    : isDrawer
      ? 'group relative inline-flex w-full cursor-pointer items-center justify-center rounded-xl p-[1.5px] bg-gradient-to-r from-[#20A99B] via-[#D7BA83] to-[#3B82F6] shadow-[0_8px_22px_-6px_rgba(32,169,155,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-[0_14px_26px_-6px_rgba(215,186,131,0.55)] active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20A99B] whitespace-nowrap shrink-0'
      : isCompact
        ? 'group relative inline-flex cursor-pointer items-center justify-center rounded-full p-[1.5px] bg-gradient-to-r from-[#20A99B] via-[#D7BA83] to-[#3B82F6] shadow-[0_8px_20px_-6px_rgba(32,169,155,0.45)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-[0_12px_26px_-6px_rgba(215,186,131,0.55)] active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20A99B] whitespace-nowrap shrink-0'
        : 'group relative inline-flex cursor-pointer items-center justify-center rounded-full p-[1.5px] bg-gradient-to-r from-[#20A99B] via-[#D7BA83] to-[#3B82F6] shadow-[0_10px_26px_-8px_rgba(32,169,155,0.5)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-[0_16px_32px_-8px_rgba(215,186,131,0.6)] active:translate-y-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20A99B] whitespace-nowrap shrink-0';

  const innerClasses = isFooter
    ? 'inline-flex min-h-[38px] items-center justify-center gap-2 rounded-[10.5px] bg-gradient-to-r from-[#1A4B7C] via-[#168C83] to-[#116E68] px-3.5 py-1.5 text-xs font-semibold text-white transition-all duration-200 group-hover:from-[#215E99] group-hover:via-[#20A99B] group-hover:to-[#168C83]'
    : isDrawer
      ? 'inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-[10.5px] bg-gradient-to-r from-[#1A4B7C] via-[#168C83] to-[#116E68] px-4 py-2 text-sm font-semibold text-white transition-all duration-200 group-hover:from-[#215E99] group-hover:via-[#20A99B] group-hover:to-[#168C83]'
      : isCompact
        ? 'inline-flex min-h-[37px] items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#1A4B7C] via-[#168C83] to-[#116E68] pl-1.5 pr-3.5 py-1 text-xs font-semibold text-white transition-all duration-200 group-hover:from-[#215E99] group-hover:via-[#20A99B] group-hover:to-[#168C83]'
        : 'inline-flex min-h-[45px] items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-[#1A4B7C] via-[#168C83] to-[#116E68] pl-2 pr-5 py-1.5 text-sm font-semibold text-white transition-all duration-200 group-hover:from-[#215E99] group-hover:via-[#20A99B] group-hover:to-[#168C83]';

  const badgeClasses = isCompact || isFooter
    ? 'inline-flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#F2D594] via-[#D7BA83] to-[#C49A55] text-[#091321] shadow-sm transition-transform duration-200 group-hover:scale-105'
    : 'inline-flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#F2D594] via-[#D7BA83] to-[#C49A55] text-[#091321] shadow-sm transition-transform duration-200 group-hover:scale-105';

  const content = (
    <span className={innerClasses}>
      <span className={badgeClasses} aria-hidden="true">
        <LogIn className={isCompact || isFooter ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
      </span>
      <span>Sign In</span>
      {variant === 'hero' && (
        <ArrowUpRight
          className="h-4 w-4 text-[#F2D594] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
          aria-hidden="true"
        />
      )}
    </span>
  );

  if (signInHref) {
    return (
      <a
        href={signInHref}
        onClick={onClick}
        aria-label="Sign In to Imarisha Lodge System for existing customers and staff"
        className={`${outerClasses} ${className}`.trim()}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        onClick?.();
        onOpenModal?.();
      }}
      aria-label="Sign In to Imarisha Lodge System for existing customers and staff"
      className={`${outerClasses} ${className}`.trim()}
    >
      {content}
    </button>
  );
}
