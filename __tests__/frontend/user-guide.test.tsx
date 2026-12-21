// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UserGuideView } from "@/components/landing/components/UserGuideView";

describe("Operations User Guide (/guide)", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders quick start, pricing calculation order, and navigation links", () => {
    render(<UserGuideView />);

    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByText(/Go live in 5 clear steps/i)).toBeTruthy();
    expect(screen.getByText(/Order the server calculates every stay/i)).toBeTruthy();

    const demoLinks = screen.getAllByRole("link", { name: /Demo/i });
    expect(demoLinks.length).toBeGreaterThanOrEqual(2);
    expect(demoLinks[0]?.getAttribute("href")).toBe("/#demo");

    expect(screen.getByRole("link", { name: "Sign In" }).getAttribute("href")).toBe("/login");
    expect(screen.getAllByRole("link", { name: /Back to Home/i })[0]?.getAttribute("href")).toBe("/");
  });

  it("switches role-by-role playbooks cleanly", () => {
    render(<UserGuideView />);

    const housekeeperTab = screen.getByRole("tab", { name: "Housekeeper" });
    fireEvent.click(housekeeperTab);

    expect(housekeeperTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: /Turn departed rooms around quickly/i })).toBeTruthy();
  });

  it("filters sections and FAQs with live search and recovers from empty results", () => {
    render(<UserGuideView />);

    const searchInput = screen.getByRole("searchbox", { name: /Search the user guide/i });
    fireEvent.change(searchInput, { target: { value: "walk-in" } });

    expect(screen.getByText(/Showing .* for/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Why did Occupancy disappear on the Walk-in screen/i })).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: "zzzz-no-such-topic" } });
    expect(screen.getByText(/No matching topics found/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Show full guide/i }));
    expect(screen.getByText(/Go live in 5 clear steps/i)).toBeTruthy();
  });
});
