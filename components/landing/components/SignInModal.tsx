import { useEffect, useRef } from 'react';
import { ArrowRight, ShieldCheck, X } from 'lucide-react';
import { siteConfig } from '../config/site';

interface SignInModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SignInModal({ isOpen, onClose }: SignInModalProps) {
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
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="signin-modal-title"
    >
      <div
        className="fixed inset-0 bg-[#091321]/78 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-[#DCD7CC] bg-[#FAF8F4] text-[#1E293B] shadow-[0_32px_70px_-20px_rgba(9,19,33,0.45)]">
        <div
          aria-hidden="true"
          className="h-1.5 w-full bg-gradient-to-r from-[#20A99B] via-[#D7BA83] to-[#3B82F6]"
        />

        <div className="p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/images/imarisha-mark.png"
                alt="Imarisha Lodge System"
                width={256}
                height={256}
                decoding="async"
                className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-sm"
              />
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[#116E68] uppercase">
                  Imarisha Lodge System Workspace
                </p>
                <h2 id="signin-modal-title" className="text-xl font-bold tracking-tight text-[#14263D]">
                  Customer &amp; Staff Sign In
                </h2>
              </div>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close sign-in notice"
              className="inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center rounded-lg border border-[#DCD7CC] bg-[#F6F4EF] text-[#14263D] transition-colors hover:border-[#168C83] hover:bg-[#E7F2EF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 rounded-xl border border-[#168C83]/25 bg-[#E7F2EF]/65 p-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#116E68]" aria-hidden="true" />
              <div className="text-sm leading-relaxed text-[#1E293B]">
                <p className="font-semibold text-[#14263D]">
                  Sign in directly to your Imarisha Lodge System property workspace.
                </p>
                <p className="mt-1.5 text-[#556375]">
                  Owners, managers, receptionists, housekeepers, waiters, and accountants use their
                  assigned staff credentials to access live operations.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-2 text-xs text-[#556375]">
            <p>
              • Existing hotel teams can continue opening their property slug URL directly from
              their bookmarks.
            </p>
            <p>
              • New property? Request a guided walkthrough below to get your workspace provisioned.
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#DCD7CC] bg-[#ECE7DC]/75 px-4 py-2 text-sm font-semibold text-[#14263D] transition-colors hover:bg-[#DCD7CC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
            >
              Close
            </button>

            {siteConfig.routes.signIn ? (
              <a
                href={siteConfig.routes.signIn}
                onClick={onClose}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1A4B7C] via-[#168C83] to-[#116E68] px-5 py-2 text-sm font-semibold text-white transition-all hover:from-[#215E99] hover:via-[#20A99B] hover:to-[#168C83]"
              >
                <span>Continue to Imarisha Lodge System Login</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            ) : (
              <a
                href="#demo"
                onClick={onClose}
                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#168C83] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#116E68] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14263D]"
              >
                <span>Request Workspace Access</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
