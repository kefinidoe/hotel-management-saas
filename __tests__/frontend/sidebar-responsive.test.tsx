// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import Sidebar from "@/components/Sidebar";
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/rooms" }));

describe("workspace navigation", () => {
  it("opens and closes mobile navigation without changing allowed links", () => {
    render(<Sidebar userRole="HOTEL_OWNER" hotelName="Hotel" />);
    const open = screen.getByRole("button", { name: "Open navigation" });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("link", { name: "Rooms" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(open);
    fireEvent.click(screen.getByRole("link", { name: "Rooms" }));
    expect(open.getAttribute("aria-expanded")).toBe("false");
  });
  it("retains role restrictions", () => {
    render(<Sidebar userRole="HOUSEKEEPER" hotelName="Hotel" />);
    expect(screen.getByRole("link", { name: "Housekeeping" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Staff" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Reports" })).toBeNull();
  });
});
