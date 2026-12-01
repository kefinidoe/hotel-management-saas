import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), menu: vi.fn(), dashboard: vi.fn() }));
vi.mock("@/lib/page-auth", () => ({ requirePageRole: mocks.auth }));
vi.mock("@/lib/menu-snapshot", () => ({ loadMenuSnapshot: mocks.menu, InvalidMenuPriceError: class InvalidMenuPriceError extends Error {} }));
vi.mock("@/lib/restaurant-dashboard", () => ({ getRestaurantDashboardData: mocks.dashboard }));
vi.mock("@/components/restaurant/RestaurantClient", () => ({ default: () => null }));
import RestaurantPage from "@/app/dashboard/restaurant/page";

describe("restaurant page menu snapshot", () => {
  it("uses the authenticated tenant and passes fail-closed availability unchanged", async () => {
    mocks.auth.mockResolvedValue({ hotelId: "hotel-a", userId: "user-a", role: "MANAGER", hotel: { currency: "USD", timezone: "Africa/Nairobi" } });
    const menu = [{ id: "cat", name: "Food", items: [{ id: "dish", name: "Dish", price: 5, availablePortions: 0 }] }];
    mocks.menu.mockResolvedValue(menu);
    mocks.dashboard.mockResolvedValue({ folios: [], paymentMethods: [], activity: [], todayTotal: 0 });
    const page = await RestaurantPage();
    expect(mocks.menu).toHaveBeenCalledWith("hotel-a");
    expect(mocks.dashboard).toHaveBeenCalledWith("hotel-a", "Africa/Nairobi");
    expect(page.props.menu).toEqual(menu);
    expect(page.props.activeTenantId).toBe("hotel-a");
    expect(page.props.currency).toBe("USD");
  });
  it("does not replace a failed availability read with an unrestricted menu", async () => {
    mocks.menu.mockRejectedValueOnce(new Error("database unavailable"));
    await expect(RestaurantPage()).rejects.toThrow("database unavailable");
  });
});
