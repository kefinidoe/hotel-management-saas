"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import type { RoomStatus } from "@prisma/client";
import type {
  DashboardLiveOccupancy,
  DashboardLiveRoom,
} from "@/lib/dashboard-analytics";
import {
  isBookableToday,
  ROOM_STATUS_HINTS,
  ROOM_STATUS_LABELS,
  roomStatusDotClasses,
} from "@/lib/room-status";
import ModalDialog from "@/components/ui/ModalDialog";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import { ApiRequestError, apiErrorMessage, requestJson } from "@/lib/client-api";

type RoomFilter =
  | "ALL"
  | "READY"
  | "OCCUPIED"
  | "CLEANING"
  | "OUT_OF_SERVICE"
  | "RESERVED";

function matchesFilter(status: RoomStatus, filter: RoomFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "READY") return isBookableToday(status);
  if (filter === "OCCUPIED") return status === "OCCUPIED";
  if (filter === "CLEANING") return status === "DIRTY" || status === "CLEANING";
  if (filter === "OUT_OF_SERVICE")
    return status === "MAINTENANCE" || status === "OUT_OF_ORDER";
  if (filter === "RESERVED") return status === "RESERVED";
  return true;
}

function shortRoomStatusLabel(status: RoomStatus): string {
  switch (status) {
    case "AVAILABLE":
      return "Ready";
    case "READY":
      return "Ready";
    case "OCCUPIED":
      return "Occupied";
    case "DIRTY":
      return "Needs Cleaning";
    case "CLEANING":
      return "Cleaning";
    case "MAINTENANCE":
      return "Maintenance";
    case "OUT_OF_ORDER":
      return "Out of Service";
    case "RESERVED":
      return "Reserved";
    default:
      return ROOM_STATUS_LABELS[status] ?? status;
  }
}

function tileSurfaceClasses(status: RoomStatus): string {
  switch (status) {
    case "AVAILABLE":
    case "READY":
      return "border-success/25 bg-success-bg/25 hover:border-success/50";
    case "OCCUPIED":
      return "border-accent-300/75 bg-accent-50/55 hover:border-accent-400";
    case "DIRTY":
      return "border-warning/30 bg-warning-bg/35 hover:border-warning/50";
    case "CLEANING":
    case "RESERVED":
      return "border-info/25 bg-info-bg/25 hover:border-info/50";
    case "MAINTENANCE":
    case "OUT_OF_ORDER":
      return "border-danger/25 bg-danger-bg/25 hover:border-danger/50";
    default:
      return "border-border bg-surface-secondary/50 hover:border-primary-300";
  }
}

function roomStatusTone(status: RoomStatus): StatusTone {
  switch (status) {
    case "AVAILABLE":
    case "READY":
      return "success";
    case "OCCUPIED":
      return "accent";
    case "DIRTY":
      return "warning";
    case "CLEANING":
    case "RESERVED":
      return "info";
    case "MAINTENANCE":
    case "OUT_OF_ORDER":
      return "danger";
    default:
      return "neutral";
  }
}

function floorHeading(floor: string | null): string {
  const cleaned = (floor ?? "").trim();
  if (!cleaned) return "Unassigned Floor";
  return /^floor\b/i.test(cleaned) ? cleaned : `Floor ${cleaned}`;
}

function formatStayDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function outcomeUncertain(error: unknown) {
  return (
    !(error instanceof ApiRequestError) ||
    error.kind === "network" ||
    error.kind === "invalid-response" ||
    (error.status !== undefined && error.status >= 500)
  );
}

export default function LiveOccupancyCard({
  occupancy,
  canManageRooms,
  canAccessFrontDesk,
  canAccessHousekeeping,
}: {
  occupancy: DashboardLiveOccupancy;
  canManageRooms: boolean;
  canAccessFrontDesk: boolean;
  canAccessHousekeeping: boolean;
}) {
  const router = useRouter();
  const [rooms, setRooms] = useState<DashboardLiveRoom[]>(occupancy.rooms);

  useEffect(() => {
    setRooms(occupancy.rooms);
  }, [occupancy.rooms]);
  const [filter, setFilter] = useState<RoomFilter>("ALL");
  const [selectedRoom, setSelectedRoom] = useState<DashboardLiveRoom | null>(null);
  const [confirmHold, setConfirmHold] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const counts = useMemo(() => {
    let occupied = 0;
    let ready = 0;
    let cleaning = 0;
    let outOfService = 0;
    let reserved = 0;
    for (const room of rooms) {
      if (room.status === "OCCUPIED") occupied += 1;
      else if (isBookableToday(room.status)) ready += 1;
      else if (room.status === "DIRTY" || room.status === "CLEANING") cleaning += 1;
      else if (room.status === "MAINTENANCE" || room.status === "OUT_OF_ORDER")
        outOfService += 1;
      else if (room.status === "RESERVED") reserved += 1;
    }
    return {
      total: rooms.length,
      occupied,
      ready,
      cleaning,
      outOfService,
      reserved,
    };
  }, [rooms]);

  const filteredRooms = useMemo(
    () => rooms.filter((room) => matchesFilter(room.status, filter)),
    [rooms, filter]
  );

  const groupedFloors = useMemo(() => {
    const groups: Array<{ key: string; label: string; rooms: DashboardLiveRoom[] }> = [];
    const byKey = new Map<string, DashboardLiveRoom[]>();

    for (const room of filteredRooms) {
      const label = floorHeading(room.floor);
      const existing = byKey.get(label);
      if (existing) {
        existing.push(room);
      } else {
        const list = [room];
        byKey.set(label, list);
        groups.push({ key: label, label, rooms: list });
      }
    }
    return groups;
  }, [filteredRooms]);

  const filterOptions: Array<{
    id: RoomFilter;
    label: string;
    count: number;
    dotClass?: string;
  }> = [
    { id: "ALL", label: "All", count: counts.total },
    { id: "READY", label: "Ready", count: counts.ready, dotClass: "bg-success" },
    {
      id: "OCCUPIED",
      label: "Occupied",
      count: counts.occupied,
      dotClass: "bg-accent-500",
    },
    { id: "CLEANING", label: "Cleaning", count: counts.cleaning, dotClass: "bg-info" },
    {
      id: "OUT_OF_SERVICE",
      label: "Out of Service",
      count: counts.outOfService,
      dotClass: "bg-danger",
    },
    ...(counts.reserved > 0
      ? [
          {
            id: "RESERVED" as const,
            label: "Reserved",
            count: counts.reserved,
            dotClass: "bg-primary-500",
          },
        ]
      : []),
  ];

  function openInspect(room: DashboardLiveRoom) {
    setSelectedRoom(room);
    setConfirmHold(false);
    setActionError(null);
  }

  function closeInspect() {
    if (busy) return;
    setSelectedRoom(null);
    setConfirmHold(false);
    setActionError(null);
  }

  async function takeOutOfOrder(room: DashboardLiveRoom) {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      const result = await requestJson<{ id?: string; status?: RoomStatus }>(
        `/api/rooms/${room.id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "OUT_OF_ORDER" }),
        }
      );
      if (!result || result.id !== room.id) {
        throw new ApiRequestError("Invalid room update response.", {
          kind: "invalid-response",
        });
      }
      setRooms((prev) =>
        prev.map((item) =>
          item.id === room.id ? { ...item, status: "OUT_OF_ORDER" } : item
        )
      );
      setSelectedRoom(null);
      setConfirmHold(false);
      router.refresh();
    } catch (error) {
      if (outcomeUncertain(error)) {
        router.refresh();
        setActionError(
          "The update outcome is uncertain. Refresh and verify the room status before trying again."
        );
      } else {
        setActionError(apiErrorMessage(error, "Could not take room out of order."));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Live Occupancy"
      className="card flex flex-col p-5 sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-lg font-bold text-navy">Live Occupancy</h2>
            <span className="text-xs font-semibold text-text-secondary tabular-nums">
              {counts.occupied} / {counts.total} occupied
            </span>
          </div>
          <p className="mt-0.5 text-xs text-text-secondary">
            <span className="tabular-nums">{counts.ready}</span> bookable right now · Click any room to inspect or update
          </p>
        </div>

        <Link
          href="/dashboard/rooms"
          className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:text-primary-800 whitespace-nowrap"
        >
          Manage Rooms <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      {/* Status Filter Tabs */}
      <div
        role="group"
        aria-label="Filter rooms by status"
        className="mt-4 flex flex-wrap items-center gap-2"
      >
        {filterOptions.map((option) => {
          const active = filter === option.id;
          return (
            <button
              key={option.id}
              type="button"
              onClick={() => setFilter(option.id)}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? "border-navy bg-navy text-white shadow-sm"
                  : "border-border bg-surface-secondary/70 text-text-secondary hover:border-primary-300 hover:text-navy"
              }`}
            >
              {option.dotClass && (
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    active ? "bg-white" : option.dotClass
                  }`}
                />
              )}
              <span>{option.label}</span>
              <span
                className={`tabular-nums ${
                  active ? "text-white/85" : "text-text-muted"
                }`}
              >
                {option.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Floor-Grouped Room Grid */}
      <div className="mt-4 max-h-[430px] space-y-4 overflow-y-auto pr-1">
        {groupedFloors.length === 0 ? (
          <div className="rounded-control border border-dashed border-border bg-surface-secondary/40 px-4 py-8 text-center">
            <p className="text-sm font-medium text-text-primary">
              No rooms match this status filter.
            </p>
            <button
              type="button"
              onClick={() => setFilter("ALL")}
              className="btn-secondary mt-3 text-xs"
            >
              Show All Rooms
            </button>
          </div>
        ) : (
          groupedFloors.map((group) => (
            <div key={group.key} className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-1">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                  {group.label}
                </h3>
                <span className="text-[11px] font-medium text-text-muted tabular-nums">
                  {group.rooms.length}{" "}
                  {group.rooms.length === 1 ? "room" : "rooms"}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
                {group.rooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => openInspect(room)}
                    className={`group flex flex-col justify-between rounded-control border p-3 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600/40 ${tileSurfaceClasses(
                      room.status
                    )}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-navy tabular-nums">
                        {room.number}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${roomStatusDotClasses(
                          room.status
                        )}`}
                      />
                    </div>
                    <p className="mt-1.5 text-xs font-semibold text-navy/90 truncate">
                      {shortRoomStatusLabel(room.status)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-text-secondary truncate">
                      {room.occupant
                        ? room.occupant.guestName
                        : room.roomTypeName}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Inspect / Quick-Action Room Modal */}
      {selectedRoom && (
        <ModalDialog
          title={`Room ${selectedRoom.number}`}
          subtitle={`${selectedRoom.roomTypeName}${
            selectedRoom.floor ? ` · ${floorHeading(selectedRoom.floor)}` : ""
          }`}
          onClose={closeInspect}
          busy={busy}
        >
          <div className="space-y-4">
            {actionError && (
              <p
                role="alert"
                className="rounded-control border border-danger/30 bg-danger-bg/60 px-3 py-2 text-xs text-danger"
              >
                {actionError}
              </p>
            )}

            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                Current Status
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={roomStatusTone(selectedRoom.status)}>
                  {ROOM_STATUS_LABELS[selectedRoom.status]}
                </StatusBadge>
                <span className="text-xs text-text-secondary">
                  {ROOM_STATUS_HINTS[selectedRoom.status]}
                </span>
              </div>
            </div>

            {selectedRoom.occupant && (
              <div className="rounded-control border border-border bg-surface-secondary/60 p-3 space-y-1 text-xs">
                <p className="font-semibold uppercase tracking-wider text-text-muted text-[11px]">
                  Current In-House Stay
                </p>
                <p className="font-semibold text-navy text-sm">
                  {selectedRoom.occupant.guestName}
                </p>
                <p className="text-text-secondary tabular-nums">
                  Booking{" "}
                  <span className="font-mono font-semibold text-navy">
                    {selectedRoom.occupant.reservationCode}
                  </span>{" "}
                  · {formatStayDate(selectedRoom.occupant.checkInDate)} –{" "}
                  {formatStayDate(selectedRoom.occupant.checkOutDate)}
                </p>
              </div>
            )}

            {selectedRoom.notes && (
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Room Notes
                </p>
                <p className="text-sm text-text-secondary">{selectedRoom.notes}</p>
              </div>
            )}

            {canManageRooms &&
              ["AVAILABLE", "READY", "DIRTY", "CLEANING"].includes(
                selectedRoom.status
              ) && (
                <div className="border-t border-border pt-3">
                  {!confirmHold ? (
                    <button
                      type="button"
                      onClick={() => setConfirmHold(true)}
                      disabled={busy}
                      className="btn-secondary w-full text-xs"
                    >
                      Take Out of Order
                    </button>
                  ) : (
                    <div className="space-y-2 rounded-control border border-warning/30 bg-warning-bg/40 p-3">
                      <p className="text-xs text-text-primary">
                        Mark Room {selectedRoom.number} as out of order? Active reservations must be resolved first.
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => takeOutOfOrder(selectedRoom)}
                          disabled={busy}
                          className="btn-danger flex-1 text-xs"
                        >
                          {busy ? "Updating..." : "Confirm Out of Order"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmHold(false)}
                          disabled={busy}
                          className="btn-secondary flex-1 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              {canAccessFrontDesk && (
                <Link
                  href="/dashboard/front-desk"
                  className="btn-primary flex-1 text-xs"
                >
                  Open Front Desk
                </Link>
              )}
              {canAccessHousekeeping &&
                (selectedRoom.status === "DIRTY" ||
                  selectedRoom.status === "CLEANING") && (
                  <Link
                    href="/dashboard/housekeeping"
                    className="btn-secondary flex-1 text-xs"
                  >
                    Housekeeping Board
                  </Link>
                )}
              <Link
                href="/dashboard/rooms"
                className="btn-secondary flex-1 text-xs"
              >
                Manage Rooms
              </Link>
            </div>
          </div>
        </ModalDialog>
      )}
    </section>
  );
}
