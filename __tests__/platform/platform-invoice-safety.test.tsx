// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import PlatformClient from "@/components/platform/PlatformClient";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const hotels = ["alpha", "beta"].map(id => ({
  hotelId:id, hotelName:`Hotel ${id}`, hotelSlug:id, currency:"KES",
  subscription:{planId:"BAND_1_10",planName:"1–10 rooms",storedStatus:"ACTIVE",effectiveStatus:"ACTIVE",isOperational:true,isOverdue:false,daysRemaining:20,billingInterval:"MONTHLY",amountExact:"3500",currency:"KES"},
  usage:{rooms:{current:1,max:10},staff:{current:1,max:10}},
}));
const response = (data: unknown, ok = true) => ({ok, json:async () => data});
const invoice = (id: string) => ({id,invoiceNumber:`INV-${id}`,status:"ISSUED",source:"INVOICE",currency:"KES",amount:3500,paymentReference:null});
function deferred<T>() {
  let resolve!: (value:T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return {promise,resolve};
}
function mockFetch(handler: (url:string, init?:RequestInit) => unknown) {
  const mock = vi.fn().mockImplementation((url:string, init?:RequestInit) => {
    if (url.includes("/api/platform/overview")) return Promise.resolve(response({metrics:{},recentHotels:[],recentAuditLogs:[]}));
    if (url.includes("/api/platform/hotels?")) return Promise.resolve(response({hotels:[],totalPages:1}));
    if (url.includes("/api/platform/subscriptions?")) return Promise.resolve(response({subscriptions:hotels,summary:null,availablePlans:[]}));
    return handler(url,init);
  });
  vi.stubGlobal("fetch",mock);
  return mock;
}
async function open(hotel:string) {
  fireEvent.click(screen.getByRole("button",{name:"Subscriptions & Plans"}));
  const row = (await screen.findByText(`Hotel ${hotel}`)).closest("tr")!;
  await act(async () => {});
  fireEvent.click(within(row).getByRole("button",{name:"Manage Plan"}));
  await act(async () => {});
  return screen.getByRole("dialog",{name:"Manage Plan, Billing and Invoices"});
}

describe("platform billing history safeguards", () => {
  it("does not display a late response for a previously selected hotel", async () => {
    const alpha = deferred<ReturnType<typeof response>>();
    mockFetch(url => url.includes("/alpha/") ? alpha.promise : Promise.resolve(response({invoices:[invoice("beta")]})));
    render(<PlatformClient />);
    const dialogA = await open("alpha");
    expect(within(dialogA).getByText("Loading invoice history...")).toBeTruthy();
    expect(within(dialogA).queryByText("No recorded invoices yet.")).toBeNull();
    fireEvent.click(within(dialogA).getByRole("button",{name:"Close subscription plan modal"}));
    const rowB = screen.getByText("Hotel beta").closest("tr")!;
    fireEvent.click(within(rowB).getByRole("button",{name:"Manage Plan"}));
    const dialogB = screen.getByRole("dialog",{name:"Manage Plan, Billing and Invoices"});
    expect(await within(dialogB).findByText("INV-beta")).toBeTruthy();
    await act(async () => { alpha.resolve(response({invoices:[invoice("alpha")]})); await alpha.promise; });
    expect(within(dialogB).queryByText("INV-alpha")).toBeNull();
    expect(within(dialogB).getByText("INV-beta")).toBeTruthy();
  });

  it("rejects a stale response even when the same hotel is closed and reopened", async () => {
    const old = deferred<ReturnType<typeof response>>();
    let reads = 0;
    mockFetch(() => { reads += 1; return reads === 1 ? old.promise : Promise.resolve(response({invoices:[invoice("fresh")]})); });
    render(<PlatformClient />);
    const first = await open("alpha");
    fireEvent.click(within(first).getByRole("button",{name:"Close subscription plan modal"}));
    fireEvent.click(within(screen.getByText("Hotel alpha").closest("tr")!).getByRole("button",{name:"Manage Plan"}));
    const current = screen.getByRole("dialog",{name:"Manage Plan, Billing and Invoices"});
    await within(current).findByText("INV-fresh");
    await act(async () => { old.resolve(response({invoices:[invoice("stale")]})); await old.promise; });
    expect(within(current).queryByText("INV-stale")).toBeNull();
    expect(within(current).getByText("INV-fresh")).toBeTruthy();
  });

  it("does not call malformed invoice data an empty history", async () => {
    mockFetch(() => Promise.resolve(response({invoices:null})));
    render(<PlatformClient />);
    const dialog = await open("alpha");
    expect(await within(dialog).findByText(/Invoice history could not be loaded/)).toBeTruthy();
    expect(within(dialog).queryByText("No recorded invoices yet.")).toBeNull();
  });

  it("reports failed history, supports retry, and requires an explicit void reason and confirmation", async () => {
    let reads = 0;
    const mock = mockFetch((_url,init) => {
      if (init?.method === "PATCH") return Promise.resolve(response({success:true}));
      reads += 1;
      return Promise.resolve(reads === 1 ? response({},false) : response({invoices:[invoice("alpha")]}));
    });
    vi.stubGlobal("confirm",vi.fn().mockReturnValue(false));
    render(<PlatformClient />);
    const dialog = await open("alpha");
    expect(await within(dialog).findByText(/Invoice history could not be loaded/)).toBeTruthy();
    expect(within(dialog).queryByText("No recorded invoices yet.")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button",{name:"Retry invoice history"}));
    await within(dialog).findByText("INV-alpha");
    const voidButton = within(dialog).getByRole("button",{name:"Void"}) as HTMLButtonElement;
    expect(voidButton.disabled).toBe(true);
    fireEvent.change(within(dialog).getByPlaceholderText(/Verified M-Pesa/),{target:{value:"Correct mistaken invoice"}});
    expect(voidButton.disabled).toBe(false);
    fireEvent.click(voidButton);
    expect(mock.mock.calls.filter(([,init]) => init?.method === "PATCH")).toHaveLength(0);
    vi.mocked(window.confirm).mockReturnValue(true);
    await act(async () => { fireEvent.click(voidButton); });
    await waitFor(() => expect(mock.mock.calls.filter(([,init]) => init?.method === "PATCH")).toHaveLength(1));
    const payload = JSON.parse(mock.mock.calls.find(([,init]) => init?.method === "PATCH")![1]!.body as string);
    expect(payload).toEqual({action:"MARK_INVOICE_VOID",invoiceId:"alpha",reason:"Correct mistaken invoice"});
    await waitFor(() => expect((within(dialog).getByRole("button",{name:"Void"}) as HTMLButtonElement).disabled).toBe(false));
  });

  it("warns that manual payment creates a new receipt rather than settling an earlier invoice", async () => {
    mockFetch(() => Promise.resolve(response({invoices:[]})));
    render(<PlatformClient />);
    const dialog = await open("alpha");
    await within(dialog).findByText("No recorded invoices yet.");
    const action = within(dialog).getAllByRole("combobox")[0];
    fireEvent.change(action,{target:{value:"ACTIVATE_MANUAL_PAYMENT"}});
    expect(within(dialog).getByText(/does not automatically settle an existing unpaid invoice/)).toBeTruthy();
  });
  it("submits a selected invoice with its full amount and explicit verification", async () => {
    const mock = mockFetch((_url, init) => init?.method === "PATCH" ? Promise.resolve(response({ success: true, invoiceNumber: "INV-alpha" })) : Promise.resolve(response({ invoices: [invoice("alpha")] })));
    render(<PlatformClient />);
    const dialog = await open("alpha");
    await within(dialog).findByText("INV-alpha");
    fireEvent.change(within(dialog).getAllByRole("combobox")[0], { target: { value: "ACTIVATE_MANUAL_PAYMENT" } });
    fireEvent.change(within(dialog).getByLabelText("Apply payment to"), { target: { value: "alpha" } });
    expect(within(dialog).getByText(/Full payment only/)).toBeTruthy();
    fireEvent.change(within(dialog).getByPlaceholderText("e.g. SJK89L2M1P"), { target: { value: "REF-123" } });
    fireEvent.change(within(dialog).getByPlaceholderText(/Verified M-Pesa/), { target: { value: "Verified bank record" } });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /independently checked/ }));
    const form = within(dialog).getByPlaceholderText("e.g. SJK89L2M1P").closest("form")!;
    await act(async () => { fireEvent.submit(form); });
    await waitFor(() => expect(mock.mock.calls.some(([, init]) => init?.method === "PATCH")).toBe(true));
    const body = JSON.parse(mock.mock.calls.find(([, init]) => init?.method === "PATCH")![1]!.body as string);
    expect(body).toMatchObject({ action: "ACTIVATE_MANUAL_PAYMENT", invoiceId: "alpha", referenceCode: "REF-123", amountPaid: 3500, paymentVerified: true });
  });

});
