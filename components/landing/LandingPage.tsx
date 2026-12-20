"use client";

import { useEffect, useState } from "react";
import { AudienceSection } from "./components/AudienceSection";
import { DemoSection } from "./components/DemoSection";
import { DepartmentWorkflow } from "./components/DepartmentWorkflow";
import { FAQSection } from "./components/FAQSection";
import { FeatureShowcase } from "./components/FeatureShowcase";
import { FinalCTA } from "./components/FinalCTA";
import { Footer } from "./components/Footer";
import { HeroSection } from "./components/HeroSection";
import { MobileNavigation } from "./components/MobileNavigation";
import { Navbar } from "./components/Navbar";
import { PlatformOverview } from "./components/PlatformOverview";
import { PricingSection } from "./components/PricingSection";
import { ProblemSection } from "./components/ProblemSection";
import { ReportsPreview } from "./components/ReportsPreview";
import { SignInModal } from "./components/SignInModal";
import { WhatsAppFloatingButton } from "./components/WhatsAppFloatingButton";
import { WorkflowSection } from "./components/WorkflowSection";
import type { SelectedPricingPlan } from "./config/pricing";

export function LandingPage() {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSignInModalOpen, setIsSignInModalOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<SelectedPricingPlan | null>(null);

  const openSignInModal = () => setIsSignInModalOpen(true);

  useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen || isSignInModalOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMobileMenuOpen, isSignInModalOpen]);

  return (
    <div id="top" className="min-h-screen overflow-x-clip bg-[#F6F4EF] text-[#1E293B]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#14263D] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <Navbar
        isMobileMenuOpen={isMobileMenuOpen}
        onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        onOpenSignInModal={openSignInModal}
      />

      <MobileNavigation
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        onOpenSignInModal={openSignInModal}
      />

      <main id="main-content">
        <HeroSection />
        <ProblemSection />
        <PlatformOverview />
        <FeatureShowcase />
        <WorkflowSection />
        <DepartmentWorkflow />
        <AudienceSection />
        <ReportsPreview />
        <PricingSection onSelectBand={(plan) => setSelectedPlan({ ...plan })} />
        <DemoSection
          selectedPlan={selectedPlan}
          onClearSelectedPlan={() => setSelectedPlan(null)}
        />
        <FAQSection />
        <FinalCTA onOpenSignInModal={openSignInModal} />
      </main>

      <Footer onOpenSignInModal={openSignInModal} />

      <WhatsAppFloatingButton hidden={isMobileMenuOpen || isSignInModalOpen} />

      <SignInModal
        isOpen={isSignInModalOpen}
        onClose={() => setIsSignInModalOpen(false)}
      />
    </div>
  );
}
