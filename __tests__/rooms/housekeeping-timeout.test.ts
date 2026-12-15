import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  transaction: vi.fn(),
  findFirst: vi.fn(),
  roomFindUnique: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({
  getTenantFromRoute: async () => ({ hotelId: "hotel-a", userId: "user-a", role: "MANAGER" }),
  requireRole: () => null,
  requireModule: async () => null,
  ROLE_GROUPS: { HOUSEKEEPING: ["MANAGER", "HOUSEKEEPER"], MAINTENANCE: ["MANAGER", "MAINTENANCE"] },
}));

vi.mock("@/lib/page-auth", () => ({
  requirePageRole: async () => ({ hotelId: "hotel-a", userId: "user-a", role: "MANAGER" }),
}));

vi.mock("@/lib/notifications", () => ({
  notify: state.notify,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    housekeepingTask: { findFirst: state.findFirst },
    maintenanceTicket: { findFirst: state.findFirst },
    $transaction: state.transaction,
  },
}));

import { GET as getHousekeepingBoard } from "@/app/api/housekeeping/route";
import { PUT as putHousekeepingTask } from "@/app/api/housekeeping/[id]/route";
import HousekeepingPage from "@/app/dashboard/housekeeping/page";
import { GET as getMaintenanceBoard, POST as postMaintenanceTicket } from "@/app/api/maintenance/route";
import { PUT as putMaintenanceTicket } from "@/app/api/maintenance/[id]/route";
import MaintenancePage from "@/app/dashboard/maintenance/page";
import { AuditPersistenceError } from "@/lib/audit";

const housekeepingRequest = (body: Record<string, unknown>) =>
  new Request("http://localhost/api/housekeeping/task-a", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const maintenancePostRequest = (body: Record<string, unknown>) =>
  new Request("http://localhost/api/maintenance", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const maintenancePutRequest = (body: Record<string, unknown>) =>
  new Request("http://localhost/api/maintenance/ticket-a", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const ctx = { params: Promise.resolve({ id: "task-a" }) };

beforeEach(() => {
  state.transaction.mockReset();
  state.findFirst.mockReset();
  state.roomFindUnique.mockReset();
  state.notify.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("housekeeping and maintenance transaction timeouts", () => {
  it("passes bounded Serializable wait/timeout options and avoids duplicate room lookups on housekeeping update", async () => {
    state.findFirst.mockResolvedValue({
      id: "task-a",
      hotelId: "hotel-a",
      roomId: "room-a",
      status: "NEEDS_CLEANING",
      assigneeId: null,
      priority: "normal",
    });
    state.roomFindUnique.mockResolvedValue({ id: "room-a", status: "DIRTY", isActive: true });
    state.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        $queryRaw: async () => [],
        auditLog: { create: async () => ({}) },
        housekeepingTask: {
          findFirst: async () => ({
            id: "task-a",
            hotelId: "hotel-a",
            roomId: "room-a",
            status: "IN_PROGRESS",
            assigneeId: null,
            priority: "normal",
          }),
          updateMany: async () => ({ count: 1 }),
        },
        room: {
          findUnique: state.roomFindUnique,
          updateMany: async () => ({ count: 1 }),
        },
        reservationRoom: { findFirst: async () => null },
        maintenanceTicket: { findFirst: async () => null },
      }),
    );

    const response = await putHousekeepingTask(housekeepingRequest({ status: "IN_PROGRESS" }), ctx);
    expect(response.status).toBe(200);
    expect(state.roomFindUnique).toHaveBeenCalledTimes(1);
    expect(state.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
      maxWait: 10_000,
      timeout: 30_000,
    });
  });

  it("reuses linkedRoom without extra room lookup when reporting an inspection maintenance defect", async () => {
    state.findFirst.mockResolvedValue({
      id: "task-a",
      hotelId: "hotel-a",
      roomId: "room-a",
      status: "READY_FOR_INSPECTION",
      assigneeId: null,
      priority: "normal",
    });
    state.roomFindUnique.mockResolvedValue({ id: "room-a", status: "CLEANING", isActive: true });
    state.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        $queryRaw: async () => [],
        auditLog: { create: async () => ({}) },
        housekeepingTask: {
          findFirst: async () => ({
            id: "task-a",
            hotelId: "hotel-a",
            roomId: "room-a",
            status: "READY_FOR_INSPECTION",
            assigneeId: null,
            priority: "normal",
          }),
          updateMany: async () => ({ count: 1 }),
        },
        room: {
          findUnique: state.roomFindUnique,
          updateMany: async () => ({ count: 1 }),
        },
        reservationRoom: { findFirst: async () => null },
        maintenanceTicket: {
          findFirst: async () => null,
          create: async () => ({ id: "ticket-1" }),
        },
      }),
    );

    const response = await putHousekeepingTask(
      housekeepingRequest({ status: "NEEDS_CLEANING", maintenanceIssue: "Broken shower mixer" }),
      ctx,
    );
    expect(response.status).toBe(200);
    expect(state.roomFindUnique).toHaveBeenCalledTimes(1);
  });

  it.each(["P2028", "P2024"])("returns no-store 503 for housekeeping PUT %s timeout", async (code) => {
    state.findFirst.mockResolvedValue({ id: "task-a", hotelId: "hotel-a", roomId: "room-a", status: "NEEDS_CLEANING" });
    state.transaction.mockRejectedValue(Object.assign(new Error("Transaction already closed: secret details"), { code }));

    const response = await putHousekeepingTask(housekeepingRequest({ status: "IN_PROGRESS" }), ctx);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: "Housekeeping update timed out. Refresh and try again." });
  });

  it("returns no-store 503 when AuditPersistenceError wraps a P2028 timeout", async () => {
    state.findFirst.mockResolvedValue({ id: "task-a", hotelId: "hotel-a", roomId: "room-a", status: "NEEDS_CLEANING" });
    state.transaction.mockRejectedValue(new AuditPersistenceError("HOUSEKEEPING_STATUS_CHANGED", { code: "P2028" }));

    const response = await putHousekeepingTask(housekeepingRequest({ status: "IN_PROGRESS" }), ctx);
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("does not swallow unrelated errors on housekeeping PUT", async () => {
    state.findFirst.mockResolvedValue({ id: "task-a", hotelId: "hotel-a", roomId: "room-a", status: "NEEDS_CLEANING" });
    state.transaction.mockRejectedValue(new Error("unexpected db failure"));

    await expect(putHousekeepingTask(housekeepingRequest({ status: "IN_PROGRESS" }), ctx)).rejects.toThrow("unexpected db failure");
  });

  it("handles housekeeping board API and SSR page P2028 timeouts with bounded RepeatableRead options", async () => {
    state.transaction.mockRejectedValue({ code: "P2028" });

    const apiResponse = await getHousekeepingBoard(new Request("http://localhost/api/housekeeping"));
    expect(apiResponse.status).toBe(503);
    expect(apiResponse.headers.get("cache-control")).toBe("no-store");
    expect(state.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "RepeatableRead",
      timeout: 30_000,
    });

    const page = await HousekeepingPage();
    expect(page.props.role).toBe("alert");
    expect(JSON.stringify(page.props.children)).toContain("took too long");
  });

  it("handles maintenance API and SSR page P2028 timeouts with bounded options", async () => {
    state.findFirst.mockResolvedValue({ id: "ticket-a", hotelId: "hotel-a", roomId: "room-a", status: "OPEN" });
    state.transaction.mockRejectedValue({ code: "P2028" });

    const getResponse = await getMaintenanceBoard(new Request("http://localhost/api/maintenance"));
    expect(getResponse.status).toBe(503);
    expect(getResponse.headers.get("cache-control")).toBe("no-store");
    expect(state.transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "RepeatableRead",
      timeout: 30_000,
    });

    const postResponse = await postMaintenanceTicket(maintenancePostRequest({ title: "Leaking tap" }));
    expect(postResponse.status).toBe(503);
    expect(postResponse.headers.get("cache-control")).toBe("no-store");
    expect(state.transaction).toHaveBeenLastCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
      maxWait: 10_000,
      timeout: 30_000,
    });

    const putResponse = await putMaintenanceTicket(maintenancePutRequest({ status: "IN_PROGRESS" }), {
      params: Promise.resolve({ id: "ticket-a" }),
    });
    expect(putResponse.status).toBe(503);
    expect(putResponse.headers.get("cache-control")).toBe("no-store");
    expect(state.transaction).toHaveBeenLastCalledWith(expect.any(Function), {
      isolationLevel: "Serializable",
      maxWait: 10_000,
      timeout: 30_000,
    });

    const page = await MaintenancePage();
    expect(page.props.role).toBe("alert");
    expect(JSON.stringify(page.props.children)).toContain("took too long");
  });
});
