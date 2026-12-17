// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LandingPage } from "@/components/landing/LandingPage";

describe("Imarisha Lodge integrated landing page", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders hero content and connects CTAs directly to live SaaS routes", () => {
    render(<LandingPage />);

    // Primary hero headline & brand presence
    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();

    // Sign In links directly to /login
    const signInLinks = screen.getAllByRole("link", {
      name: /Sign In to Imarisha Lodge/i,
    });
    expect(signInLinks.length).toBeGreaterThan(0);
    for (const link of signInLinks) {
      expect(link.getAttribute("href")).toBe("/login");
    }

    // Start Free Trial links directly to /register
    const trialLinks = screen.getAllByRole("link", {
      name: /Start (30-Day )?Free Trial/i,
    });
    expect(trialLinks.length).toBeGreaterThan(0);
    for (const link of trialLinks) {
      expect(link.getAttribute("href")).toBe("/register");
    }

    // Legal links connect to /privacy and /terms
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByRole("link", { name: "Terms of Service" }).getAttribute("href")).toBe("/terms");
  });

  it("supports interactive FAQ accordion and pricing billing toggle", () => {
    render(<LandingPage />);

    // Toggle billing cycle in Pricing section
    const yearlyButton = screen.getByRole("button", { name: /Annual/i });
    fireEvent.click(yearlyButton);
    expect(yearlyButton.getAttribute("aria-pressed")).toBe("true");

    // Expand an FAQ item
    const faqButton = screen.getByRole("button", {
      name: /What is Imarisha Lodge?/i,
    });
    expect(faqButton.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(faqButton);
    expect(faqButton.getAttribute("aria-expanded")).toBe("false");
  });
});
