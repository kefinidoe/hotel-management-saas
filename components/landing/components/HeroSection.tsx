import { ArrowRight } from 'lucide-react';
const heroLobbyImg = "/images/landing/hotel-lobby.jpg";
import { siteConfig } from '../config/site';
import { ProductPreview } from './ProductPreview';
import { TrialCTA } from './TrialCTA';

export function HeroSection() {
  return (
    <section className="relative scroll-mt-20 overflow-hidden border-b border-white/10 bg-[#091321] pt-8 pb-14 text-white sm:pt-10 sm:pb-16 lg:pt-12 lg:pb-20">
      {/* Subtle Architectural Lobby Backdrop */}
      <img
        src={heroLobbyImg}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-15 mix-blend-luminosity"
      />
      {/* Deep Slate Navy Vignette + Soft Ambient Gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(9,19,33,0.94)_0%,rgba(16,32,54,0.82)_48%,rgba(10,21,36,0.94)_100%)]"
      />
      <div
        aria-hidden="true"
        className="lp-hero-plus-grid pointer-events-none absolute inset-x-0 top-0 h-[48%] opacity-35 [mask-image:linear-gradient(to_bottom,black_15%,transparent_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 top-1/2 h-[380px] w-[460px] rounded-full bg-[#168C83]/22 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-20 top-1/2 h-[380px] w-[460px] rounded-full bg-[#C49A55]/15 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#C49A55]/14 via-[#168C83]/8 to-transparent"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="lp-fade-up mx-auto max-w-3xl text-center">
          <p className="text-xs font-semibold tracking-wide text-[#8DDED2] sm:text-[13px]">
            Hospitality Operations Platform · Built for Hotels, Resorts &amp; Lodges
          </p>

          <h1 className="mt-3 font-sans text-[clamp(2.15rem,4.1vw,3.65rem)] font-bold leading-[1.06] tracking-tight text-white [text-wrap:balance]">
            Every part of your hotel,{' '}
            <em className="font-display italic font-medium text-[#D7BA83]">finally in sync.</em>
          </h1>

          <p className="mx-auto mt-3.5 max-w-2xl text-sm leading-relaxed text-white/80 sm:text-base">
            Streamline reservations, front desk folios, 4-stage housekeeping, restaurant POS,
            kitchen inventory, and management reporting inside one connected workspace.
          </p>

          <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center sm:gap-4">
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
            <a href="#product" className="lp-btn-hero-secondary">
              Explore the Platform
            </a>
          </div>

          <p className="mt-5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs font-medium text-white/70">
            <span>30-day free trial included</span>
            <span aria-hidden="true">·</span>
            <span>9 scoped staff roles</span>
            <span aria-hidden="true">·</span>
            <span>KSh &amp; USD billing</span>
            <span aria-hidden="true">·</span>
            <span>Multi-property ready</span>
          </p>
        </div>

        {/* Live Interactive Imarisha Lodge System Software Window */}
        <div className="lp-fade-up-delayed mt-7 sm:mt-8">
          <h2 className="sr-only">Interactive Imarisha Lodge System Preview</h2>
          <ProductPreview />
        </div>
      </div>
    </section>
  );
}
