// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import PlatformClient from "@/components/platform/PlatformClient";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const subscriptions = [
  { hotelId:"active", hotelName:"Active Hotel", status:"ACTIVE", operational:true, overdue:false, days:20 },
  { hotelId:"trial", hotelName:"Trial Hotel", status:"TRIALING", operational:true, overdue:false, days:17 },
  { hotelId:"grace", hotelName:"Grace Hotel", status:"PAST_DUE", operational:true, overdue:true, days:2 },
  { hotelId:"locked", hotelName:"Locked Hotel", status:"PAST_DUE", operational:false, overdue:true, days:0 },
  { hotelId:"restricted", hotelName:"Restricted Hotel", status:"RESTRICTED", operational:false, overdue:true, days:0 },
  { hotelId:"readonly", hotelName:"Read Only Hotel", status:"READ_ONLY", operational:false, overdue:true, days:0 },
  { hotelId:"suspended", hotelName:"Suspended Hotel", status:"SUSPENDED", operational:false, overdue:true, days:0 },
  { hotelId:"expired", hotelName:"Expired Hotel", status:"TRIAL_EXPIRED", operational:false, overdue:true, days:0 },
  { hotelId:"cancelled", hotelName:"Cancelled Hotel", status:"CANCELLED", operational:false, overdue:false, days:null },
  { hotelId:"unknown", hotelName:"Unknown Hotel", status:"FUTURE_STATE", operational:undefined, overdue:true, days:null },
  { hotelId:"missing", hotelName:"Missing Hotel", status:"MISSING", operational:false, overdue:false, days:null },
  { hotelId:"unavailable", hotelName:"Unavailable Hotel", status:"PAST_DUE", operational:undefined, overdue:true, days:null },
].map(item => ({
  hotelId:item.hotelId, hotelName:item.hotelName, hotelSlug:item.hotelId, currency:"KES",
  subscription: { planId:"BAND_1_10", amountExact:"3500", currency:"KES", billingInterval:"MONTHLY", effectiveStatus:item.status, isOperational:item.operational, isOverdue:item.overdue, daysRemaining:item.days },
  usage:{ rooms:{ current:0, max:10 }, staff:{ current:0, max:10 } },
}));

describe("platform subscription status presentation", () => {
  it("distinguishes lifecycle counts, overlapping overdue counts, and subscription access states", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation((url: string) => Promise.resolve({ ok:true, json:async () => {
      if (url.includes("overview")) return { metrics:{totalHotels:10,activeHotels:10,trialingHotels:0,suspendedHotels:0,cancelledHotels:0,totalUsers:1,totalRooms:0},recentHotels:[],recentAuditLogs:[] };
      if (url.includes("/subscriptions")) return { subscriptions, summary:{ totalHotels:10, activeCount:0, trialingCount:0, restrictedCount:1, readOnlyCount:1, overdueCount:7, suspendedCount:1 }, availablePlans:[] };
      return { hotels:[], totalPages:1 };
    }})));
    render(<PlatformClient />);
    expect(await screen.findByText("Active Workspaces")).toBeTruthy();
    expect(screen.getByText("Lifecycle only; billing may restrict access")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name:"Subscriptions & Plans" }));
    await screen.findByText("Grace Hotel");
    expect(screen.getByText("Active Subscriptions")).toBeTruthy();
    expect(screen.getByText("Includes zero-amount subscriptions")).toBeTruthy();
    expect(screen.getByText("All Overdue")).toBeTruthy();
    expect(screen.getByText("Includes other status cards")).toBeTruthy();
    expect(screen.getByText("Includes missing subscriptions")).toBeTruthy();
    const row = (hotel: string) => within(screen.getByText(hotel).closest("tr")!);
    expect(row("Active Hotel").getByText("20 days in period")).toBeTruthy();
    expect(row("Trial Hotel").getByText("17 days remaining")).toBeTruthy();
    expect(row("Grace Hotel").getByText("Grace period: 2 days remaining")).toBeTruthy();
    expect(row("Locked Hotel").getByText("Grace ended; changes blocked")).toBeTruthy();
    for (const hotel of ["Restricted Hotel","Read Only Hotel"]) {
      expect(row(hotel).getByText("Changes blocked")).toBeTruthy();
      expect(row(hotel).queryByText(/Grace period/)).toBeNull();
    }
    expect(row("Suspended Hotel").getAllByText("Suspended")).toHaveLength(2);
    expect(row("Suspended Hotel").queryByText("Past Due")).toBeNull();
    expect(row("Expired Hotel").getByText("Trial expired")).toBeTruthy();
    expect(row("Cancelled Hotel").getByText("Subscription cancelled")).toBeTruthy();
    expect(row("Unknown Hotel").getByText("Status unavailable")).toBeTruthy();
    expect(row("Missing Hotel").getByText("No subscription")).toBeTruthy();
    expect(row("Unavailable Hotel").getByText("Access status unavailable")).toBeTruthy();
  });
});
