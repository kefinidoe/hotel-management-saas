// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LandingPage } from "@/components/landing/LandingPage";

describe("Imarisha Lodge System integrated landing page", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders demo-led CTAs (Request a Demo + Sign In) without public Start Free Trial links", () => {
    render(<LandingPage />);

    // Primary hero headline & brand presence
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();

    // Sign In links directly to /login
    const signInLinks = screen.getAllByRole("link", {
      name: /Sign In to Imarisha Lodge System/i,
    });
    expect(signInLinks.length).toBeGreaterThan(0);
    for (const link of signInLinks) {
      expect(link.getAttribute("href")).toBe("/login");
    }

    // Request a Demo links route to the #demo form across navbar, hero, pricing, and final CTA
    const demoLinks = screen.getAllByRole("link", {
      name: /Request a Demo/i,
    });
    expect(demoLinks.length).toBeGreaterThanOrEqual(4);
    for (const link of demoLinks) {
      expect(link.getAttribute("href")).toBe("#demo");
    }

    // Self-serve Start Free Trial links are intentionally omitted on the landing page
    expect(screen.queryAllByRole("link", { name: /Start (30-Day )?Free Trial/i })).toHaveLength(0);

    // Demo form submit button is enabled (connected to /api/demo-request)
    const submitDemo = screen.getByRole("button", { name: /Request a Demo/i });
    expect((submitDemo as HTMLButtonElement).disabled).toBe(false);

    // Legal links connect to /privacy and /terms
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "Terms of Service" }).getAttribute("href")).toBe("/terms");
  });

  it("supports interactive FAQ accordion, pricing billing toggle, and pricing-to-demo handoff", () => {
    const { container } = render(<LandingPage />);

    // Single unique #top anchor wrapper
    expect(container.querySelectorAll("#top")).toHaveLength(1);

    // Live property contact email is exposed without placeholder phrasing
    const emailLinks = screen.getAllByRole("link", { name: "info@imarishalodge.com" });
    expect(emailLinks.length).toBeGreaterThanOrEqual(1);
    expect(emailLinks[0]?.getAttribute("href")).toBe("mailto:info@imarishalodge.com");

    // Toggle billing cycle in Pricing section
    const yearlyButton = screen.getByRole("button", { name: /Annual/i });
    fireEvent.click(yearlyButton);
    expect(yearlyButton.getAttribute("aria-pressed")).toBe("true");

    // Contact links point to external email platform (mailto:info@imarishalodge.com), distinct from #demo
    const contactSalesLinks = screen.getAllByRole("link", { name: /Contact Sales/i });
    expect(contactSalesLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of contactSalesLinks) {
      const href = link.getAttribute("href") ?? "";
      expect(href.startsWith("mailto:info@imarishalodge.com")).toBe(true);
      expect(href).not.toBe("#demo");
    }

    // All WhatsApp CTAs link to WhatsApp without exposing the phone number in visible labels
    const whatsappLinks = screen.getAllByRole("link", { name: /WhatsApp/i });
    expect(whatsappLinks.length).toBeGreaterThanOrEqual(3);
    for (const link of whatsappLinks) {
      expect(link.getAttribute("href")).toContain("https://wa.me/254759809502");
      expect(link.textContent ?? "").not.toMatch(/0759/);
    }

    // Selecting a demo-backed pricing band pre-populates the Demo form room count and displays selected band context
    const pricingSection = container.querySelector("#pricing") as HTMLElement;
    const pricingDemoLinks = within(pricingSection).getAllByRole("link", { name: /Request a Demo/i });
    fireEvent.click(pricingDemoLinks[1]);
    const roomInput = screen.getByLabelText(/Number of rooms/i) as HTMLInputElement;
    expect(roomInput.value).toBe("18");
    expect(screen.getByText(/11–25 rooms · KSh 65,000 \/ year/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Clear selected plan/i }));
    expect(screen.queryByText(/11–25 rooms · KSh 65,000 \/ year/i)).toBeNull();

    // Expand/collapse an FAQ item
    const faqButton = screen.getByRole("button", {
      name: /What is Imarisha Lodge System\?/i,
    });
    expect(faqButton.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(faqButton);
    expect(faqButton.getAttribute("aria-expanded")).toBe("false");
  });
});
