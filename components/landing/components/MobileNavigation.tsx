import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { siteConfig } from '../config/site';
import { navLinks } from '../data/imarishaContent';
import { BrandLogo } from './Navbar';
import { SignInCTA } from './SignInCTA';
import { TrialCTA } from './TrialCTA';
import { PWAInstallButton } from '@/components/PWAInstallPrompt';

interface MobileNavigationProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSignInModal: () => void;
}

export function MobileNavigation({ isOpen, onClose, onOpenSignInModal }: MobileNavigationProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 lg:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Mobile navigation"
      id="mobile-navigation-drawer"
    >
      <div
        className="fixed inset-0 bg-[#091321]/70 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 flex w-full max-w-xs flex-col justify-between border-l border-[#DCD7CC] bg-[#FAF8F4] p-6 text-[#1E293B] shadow-xl">
        <div>
          <div className="flex items-center justify-between border-b border-[#DCD7CC] pb-4">
            <BrandLogo variant="drawer" onClick={onClose} />
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close navigation menu"
              className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#DCD7CC] bg-[#F6F4EF] text-[#14263D] transition-colors hover:border-[#168C83] hover:bg-[#E7F2EF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <nav aria-label="Mobile section links" className="mt-6 flex flex-col gap-1.5">
            <Link
              href="/guide"
              onClick={onClose}
              className="rounded-lg px-3 py-2.5 text-sm font-semibold text-[#116E68] transition-colors hover:bg-[#E7F2EF]"
            >
              User Guide
            </Link>
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={onClose}
                className="flex min-h-[44px] cursor-pointer items-center rounded-lg bg-[#ECE7DC]/65 px-3.5 text-base font-medium text-[#14263D] transition-colors hover:bg-[#168C83] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
              >
                {item.label}
              </a>
            ))}
          </nav>
        </div>

        <div className="flex flex-col gap-3 border-t border-[#DCD7CC] pt-5">
          <PWAInstallButton variant="landing" onAction={onClose} />
          <SignInCTA
            variant="drawer"
            onClick={onClose}
            onOpenModal={onOpenSignInModal}
          />

          {siteConfig.routes.startFreeTrial ? (
            <TrialCTA
              label="Start Free Trial"
              variant="primary"
              className="w-full"
              onClick={onClose}
            />
          ) : (
            <a
              href="#demo"
              onClick={onClose}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-xl bg-[#168C83] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#116E68]"
            >
              Request a Demo
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
