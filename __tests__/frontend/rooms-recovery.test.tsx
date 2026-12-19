// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import RoomsClient from "@/components/rooms/RoomsClient";
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const type = { id: "type-a", name: "Garden Suite", description: null, baseRate: 100, capacity: 2, mealPlan: "BED_ONLY" };
const room = { id: "room-a", number: "201", floor: "8", status: "AVAILABLE", notes: null, roomTypeId: type.id, roomTypeName: type.name };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock); refresh.mockClear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("rooms UI result handling", () => {
  it("shows actual room information without invented floor, category or amenity claims", () => {
    render(<RoomsClient initialRooms={[room]} initialRoomTypes={[type]} canManage />);
    expect(screen.getByText("Garden Suite")).toBeTruthy();
    expect(screen.getByText("Floor 8")).toBeTruthy();
    expect(screen.queryByText(/floors 1–4|Free Wi-Fi|Hot shower|Study table/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /201/ }));
    expect(screen.getByText("Room type: Garden Suite")).toBeTruthy();
    expect(screen.queryByText("Flexible Room")).toBeNull();
  });
  it("edits room details and displays shared type information", async () => {
    const suite = { ...type, amenities: ["Wi-Fi"] };
    const other = { ...type, id: "type-b", name: "Deluxe", baseRate: 250, capacity: 3, amenities: ["TV"] };
    fetchMock.mockResolvedValueOnce(json({ id: room.id }));
    render(<RoomsClient currency="KES" initialRooms={[room]} initialRoomTypes={[suite, other]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: /201/ }));
    fireEvent.change(screen.getByLabelText("Room number"), { target: { value: "202" } });
    fireEvent.change(screen.getByLabelText("Floor"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Room type"), { target: { value: "type-b" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Quiet" } });
    expect(screen.getByText("KES 250")).toBeTruthy();
    expect(screen.getByText("TV")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ number: "202", floor: "2", roomTypeId: "type-b", notes: "Quiet" });
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("presents clearly labelled room type fields and creates the same room type payload", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "type-new" }, 201));
    render(<RoomsClient currency="KES" initialRooms={[]} initialRoomTypes={[]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Room Types" }));
    expect(screen.getByRole("dialog", { name: "Room Types" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Room type name"), { target: { value: "Deluxe" } });
    fireEvent.change(screen.getByLabelText("Base rate (KES)"), { target: { value: "7500" } });
    fireEvent.change(screen.getByLabelText("Capacity"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Room type amenities"), { target: { value: "Wi-Fi, TV" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Room Type" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ name: "Deluxe", baseRate: 7500, capacity: 3, amenities: ["Wi-Fi", "TV"] });
  });
  it("shows modular capacity and fee labels without changing their payload", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "type-new" }, 201));
    render(<RoomsClient currency="KES" useModularPricing initialRooms={[]} initialRoomTypes={[]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Room Types" }));
    fireEvent.change(screen.getByLabelText("Room type name"), { target: { value: "Family" } });
    fireEvent.change(screen.getByLabelText("Base rate (KES)"), { target: { value: "9000" } });
    fireEvent.change(screen.getByLabelText("Max adults"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Max children"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Extra adult fee per night"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Room Type" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ name: "Family", baseRate: 9000, capacity: 4, maxAdults: 2, maxChildren: 2, extraAdultFee: 500 });
  });
  it("updates shared room type amenities explicitly", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: type.id }));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Room Types" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Room type amenities"), { target: { value: "TV, Wi-Fi" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).amenities).toEqual(["TV", "Wi-Fi"]);
  });
  it("keeps a validation error inside the room dialog and permits correction", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "Room number already exists." }, 400));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Add Room" }));
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "101" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add Room" }).at(-1)!);
    expect((await screen.findByRole("alert")).textContent).toContain("Room number already exists");
    expect((screen.getAllByRole("button", { name: "Add Room" }).at(-1) as HTMLButtonElement).disabled).toBe(false);
  });
  it.each(["network", "malformed"])("blocks another creation after %s outcome", async (kind) => {
    if (kind === "network") fetchMock.mockRejectedValueOnce(new TypeError("disconnected"));
    else fetchMock.mockResolvedValueOnce(json({ unexpected: true }, 201));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Add Room" }));
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "101" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add Room" }).at(-1)!);
    expect((await screen.findByRole("alert")).textContent).toContain("outcome is uncertain");
    expect((screen.getAllByRole("button", { name: "Add Room" }).at(-1) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce(); expect(refresh).toHaveBeenCalledOnce();
  });
  it("blocks a repeated status change after an uncertain response", async () => {
    fetchMock.mockResolvedValueOnce(json({ error: "failure" }, 503));
    vi.stubGlobal("confirm", () => true);
    render(<RoomsClient initialRooms={[room]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: /201/ }));
    fireEvent.click(screen.getByRole("button", { name: "Take out of order" }));
    expect((await screen.findByRole("alert")).textContent).toContain("outcome is uncertain");
    expect((screen.getByRole("button", { name: "Take out of order" }) as HTMLButtonElement).disabled).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("blocks repeated room-type creation after an uncertain response", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("disconnected"));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Room Types" }));
    fireEvent.change(screen.getByPlaceholderText("Name (e.g. Deluxe)"), { target: { value: "Suite" } });
    fireEvent.change(screen.getByPlaceholderText("Rate (currency unavailable)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Room Type" }));
    expect((await screen.findByRole("alert")).textContent).toContain("outcome is uncertain");
    expect((screen.getByRole("button", { name: "Add Room Type" }) as HTMLButtonElement).disabled).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce(); expect(refresh).toHaveBeenCalledOnce();
  });
  it("creates room types without a meal plan and preserves existing legacy plan on edit", async () => {
    fetchMock.mockResolvedValue(json({ id: "type-a" }, 201));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Room Types" }));
    expect(screen.queryByRole("combobox", { name: /meal plan/i })).toBeNull();
    expect(screen.getByText(/legacy tariff: Bed Only/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Name (e.g. Deluxe)"), { target: { value: "Suite" } });
    fireEvent.change(screen.getByPlaceholderText("Rate (currency unavailable)"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Room Type" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).not.toHaveProperty("mealPlan");
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(fetchMock.mock.calls[1][1].body))).not.toHaveProperty("mealPlan");
  });
  it("converts an existing inclusive type only on an explicit selection", async () => {
    fetchMock.mockResolvedValue(json({ id: "type-a" }, 200));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Room Types" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByText(/rate stays unchanged/)).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: /meals selected separately/i }));
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({ mealPlan: null, baseRate: 100 });
  });
  it("refreshes after a valid room creation", async () => {
    fetchMock.mockResolvedValueOnce(json({ id: "new-room" }, 201));
    render(<RoomsClient initialRooms={[]} initialRoomTypes={[type]} canManage />);
    fireEvent.click(screen.getByRole("button", { name: "Add Room" }));
    fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "101" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Add Room" }).at(-1)!);
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(screen.getAllByRole("button", { name: "Add Room" })).toHaveLength(1);
  });
  it("prevents room number/label mid-word wrapping and formats OUT_OF_ORDER cleanly", () => {
    render(
      <RoomsClient
        initialRooms={[{ ...room, status: "OUT_OF_ORDER" }]}
        initialRoomTypes={[type]}
        canManage
      />
    );
    expect(screen.getByText("Room").className).toContain("whitespace-nowrap");
    expect(screen.getByText("201").className).toContain("whitespace-nowrap");
    expect(screen.getByText("OUT OF ORDER")).toBeTruthy();
  });
});
