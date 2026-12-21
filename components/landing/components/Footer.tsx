import Link from 'next/link';
import { siteConfig } from '../config/site';
import { navLinks } from '../data/imarishaContent';
import { BrandLogo } from './Navbar';
import { SignInCTA } from './SignInCTA';

interface FooterProps {
  onOpenSignInModal: () => void;
}

export function Footer({ onOpenSignInModal }: FooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="border-t border-[#DCD7CC] bg-[#FAF8F4] py-12 text-[#1E293B] sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <BrandLogo variant="footer" />
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-[#556375]">
              A connected hotel management workspace helping hospitality teams coordinate
              reservations, rooms, housekeeping, dining, guest folios, and operational reporting.
            </p>
          </div>

          <div className="md:col-span-3">
            <div className="text-xs font-semibold text-[#14263D]">Platform</div>
            <ul className="mt-3 space-y-2.5 text-sm">
              {navLinks.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href="#reports"
                  className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                >
                  Reports
                </a>
              </li>
              <li>
                <Link
                  href="/guide"
                  className="cursor-pointer font-medium text-[#116E68] transition-colors hover:text-[#0E5954]"
                >
                  User Guide
                </Link>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4">
            <div className="text-xs font-semibold text-[#14263D]">Application &amp; Enquiries</div>
            <div className="mt-3">
              <SignInCTA variant="footer" onOpenModal={onOpenSignInModal} />
              <p className="mt-1.5 text-xs text-[#556375]">
                For existing customers &amp; hotel staff
              </p>
            </div>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                {siteConfig.routes.startFreeTrial ? (
                  <a
                    href={siteConfig.routes.startFreeTrial}
                    className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                  >
                    Start Free Trial
                  </a>
                ) : (
                  <a
                    href="#pricing"
                    className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                  >
                    Pricing &amp; Room Bands
                  </a>
                )}
              </li>
              <li>
                <a
                  href="#demo"
                  className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                >
                  Request a Demo
                </a>
              </li>
              {siteConfig.contactEmail && (
                <li>
                  <a
                    href={`mailto:${siteConfig.contactEmail}`}
                    className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                  >
                    {siteConfig.contactEmail}
                  </a>
                </li>
              )}
              <li>
                <a
                  href={siteConfig.whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                >
                  WhatsApp
                </a>
              </li>
              {siteConfig.privacyUrl && (
                <li>
                  <a
                    href={siteConfig.privacyUrl}
                    className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                  >
                    Privacy Policy
                  </a>
                </li>
              )}
              {siteConfig.termsUrl && (
                <li>
                  <a
                    href={siteConfig.termsUrl}
                    className="cursor-pointer text-[#556375] transition-colors hover:text-[#116E68]"
                  >
                    Terms of Service
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-[#DCD7CC] pt-6 text-xs text-[#556375] sm:flex-row sm:items-center sm:justify-between">
          <p>&copy; {currentYear} Imarisha Lodge System. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <p>
              Built for independent hotels, boutique properties, resorts, lodges, and guest houses.
            </p>
            <a
              href="#top"
              className="font-medium text-[#14263D] underline-offset-4 transition-colors hover:text-[#116E68] hover:underline whitespace-nowrap"
            >
              Back to top
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
