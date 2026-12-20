import { ArrowRight } from 'lucide-react';
const heroLobbyImg = "/images/landing/hotel-lobby.jpg";
import { siteConfig } from '../config/site';
import { ContactSalesCTA } from './ContactSalesCTA';
import { SignInCTA } from './SignInCTA';
import { TrialCTA } from './TrialCTA';

interface FinalCTAProps {
  onOpenSignInModal: () => void;
}

export function FinalCTA({ onOpenSignInModal }: FinalCTAProps) {
  return (
    <section
      aria-labelledby="final-cta-heading"
      className="relative overflow-hidden bg-[#14263D] py-16 text-white sm:py-20"
    >
      <img
        src={heroLobbyImg}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15 mix-blend-luminosity"
      />
      <div
        aria-hidden="true"
        className="lp-hero-plus-grid pointer-events-none absolute inset-0 opacity-20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#091321]/92 via-[#14263D]/85 to-[#091321]/92"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-8 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wide text-[#8DDED2]">
              Ready for connected operations
            </p>
            <h2
              id="final-cta-heading"
              className="mt-2 font-sans text-2xl font-bold tracking-tight text-white [text-wrap:balance] sm:text-3xl lg:text-4xl"
            >
              Your hotel deserves{' '}
              <em className="font-display italic font-medium text-[#D7BA83]">
                better-connected operations.
              </em>
            </h2>
            <p className="mt-3 text-base leading-relaxed text-white/80">
              Give front desk, housekeeping, dining, maintenance, and management one structured
              workspace. {siteConfig.trialOfferCopy}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {siteConfig.routes.startFreeTrial ? (
              <TrialCTA label="Start Free Trial" variant="hero" />
            ) : (
              <a href="#demo" className="group lp-btn-hero-primary">
                <span>Request a Demo</span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#14263D] transition-transform duration-200 group-hover:translate-x-0.5">
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </a>
            )}

            <SignInCTA variant="hero" onOpenModal={onOpenSignInModal} />

            {siteConfig.isContactSalesConfigured ? (
              <ContactSalesCTA label="Contact Sales" variant="light" />
            ) : (
              <a href="#pricing" className="lp-btn-hero-secondary">
                View Pricing
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
