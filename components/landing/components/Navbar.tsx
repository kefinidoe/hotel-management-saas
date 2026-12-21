import Link from 'next/link';
import { ArrowRight, Menu } from 'lucide-react';
import { siteConfig } from '../config/site';
import { SignInCTA } from './SignInCTA';
import { TrialCTA } from './TrialCTA';

interface NavbarProps {
  onOpenMobileMenu: () => void;
  isMobileMenuOpen: boolean;
  onOpenSignInModal: () => void;
}

const topNavLinks = [
  { label: 'Product', href: '#product' },
  { label: 'Features', href: '#features' },
  { label: 'Solutions', href: '#solutions' },
  { label: 'Pricing', href: '#pricing' },
  { label: 'FAQ', href: '#faq' },
  { label: 'User Guide', href: '/guide' },
];

interface BrandLogoProps {
  variant?: 'navbar' | 'drawer' | 'footer';
  onClick?: () => void;
}

export function BrandLogo({ variant = 'navbar', onClick }: BrandLogoProps) {
  const imageSizeClasses =
    variant === 'footer'
      ? 'h-24 w-auto sm:h-28'
      : variant === 'drawer'
        ? 'h-14 w-auto'
        : 'h-12 w-auto sm:h-14';

  return (
    <a
      href="#top"
      onClick={onClick}
      className="group inline-flex cursor-pointer items-center py-1 whitespace-nowrap shrink-0 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#168C83]"
      aria-label="Imarisha Lodge System home"
    >
      <img
        src="/images/landing/imarisha-logo.png"
        alt=""
        width={1535}
        height={1024}
        loading={variant === 'navbar' ? 'eager' : 'lazy'}
        decoding="async"
        className={`object-contain select-none transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03] ${imageSizeClasses}`}
      />
    </a>
  );
}

export function Navbar({ onOpenMobileMenu, isMobileMenuOpen, onOpenSignInModal }: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[#DCD7CC] bg-[#FAF8F4]/95 text-[#1E293B] backdrop-blur-md">
      <div className="mx-auto flex h-[76px] max-w-6xl items-center justify-between gap-3 px-4 sm:h-20 sm:gap-6 sm:px-6 lg:px-8">
        {/* Zone 1: Transparent Brand Emblem */}
        <BrandLogo variant="navbar" />

        {/* Zone 2: Concise single-line navigation links (Desktop lg+) */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-4 xl:gap-6">
          {topNavLinks.map((item) =>
            item.href.startsWith('/') ? (
              <Link
                key={item.href}
                href={item.href}
                className="relative cursor-pointer rounded-md px-2.5 py-1.5 text-sm font-medium text-[#116E68] transition-colors duration-150 hover:bg-[#E7F2EF]/80 hover:text-[#0E5954] whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
              >
                {item.label}
              </Link>
            ) : (
              <a
                key={item.href}
                href={item.href}
                className="relative cursor-pointer rounded-md px-2.5 py-1.5 text-sm font-medium text-[#1E293B]/85 transition-colors duration-150 hover:bg-[#E7F2EF]/80 hover:text-[#116E68] whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
              >
                {item.label}
              </a>
            )
          )}
        </nav>

        {/* Zone 3: Sign In (for existing customers & staff) + Primary CTA + Tablet/Mobile Drawer Toggle */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <SignInCTA variant="navbar" onOpenModal={onOpenSignInModal} />

          {siteConfig.routes.startFreeTrial ? (
            <TrialCTA
              label="Start Free Trial"
              variant="compact"
              className="hidden sm:inline-flex min-h-[40px] rounded-full px-4 py-1.5 text-xs"
            />
          ) : (
            <a
              href="#demo"
              className="group hidden sm:inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2.5 rounded-full bg-[#168C83] pl-4 pr-1.5 py-1.5 text-xs font-semibold text-white shadow-[0_8px_20px_-6px_rgba(22,140,131,0.45)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:bg-[#116E68] active:translate-y-0 whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14263D]"
            >
              <span>Request a Demo</span>
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white text-[#14263D] transition-transform duration-200 group-hover:translate-x-0.5">
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </a>
          )}

          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-navigation-drawer"
            aria-label="Open navigation menu"
            className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#DCD7CC] bg-[#F6F4EF] text-[#14263D] transition-all duration-150 hover:border-[#168C83] hover:bg-[#E7F2EF] lg:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
