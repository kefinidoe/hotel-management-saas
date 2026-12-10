"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Search, UserPlus, X } from "lucide-react";
import type { HotelRole, RoomStatus } from "@prisma/client";
import CreateReservationModal from "@/components/reservations/CreateReservationModal";
import FolioModal from "./FolioModal";
import CheckInModal from "./CheckInModal";
import RepriceDialog from "@/components/reservations/RepriceDialog";
import ExtendStayModal from "./ExtendStayModal";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";
import {
  isBookableToday,
  ROOM_STATUS_HINTS,
  ROOM_STATUS_LABELS,
  roomStatusDotClasses,
  summariseRooms,
} from "@/lib/room-status";
import { formatDisplayDate } from "@/lib/dates";

type ResRow = {
  id: string;
  code: string;
  guestName: string;
  checkInDate: string;
  checkOutDate: string;
  roomId: string;
  roomNumbers: string;
  openFolioId: string | null;
  folioSummaries?: {
    id: string;
    isClosed: boolean;
    required: number;
    paid: number;
    balance: number;
    financialFingerprint?: string;
  }[];
  hasFolio: boolean;
  pricingLines: { label: string; amount: number }[];
  requiredAmount: number;
  paidAmount: number;
  balance: number;
  nightlyRateTotal: number;
};

type Room = {
  roomTypeId?: string;
  id: string;
  number: string;
  floor: string | null;
  status: RoomStatus;
  roomTypeName: string;
  baseRate: number;
};

type RoomFilter =
  | "ALL"
  | "READY"
  | "OCCUPIED"
  | "CLEANING"
  | "OUT_OF_SERVICE"
  | "RESERVED";

function money(value: number) {
  return `${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function matchesRoomFilter(status: RoomStatus, filter: RoomFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "READY") return isBookableToday(status);
  if (filter === "OCCUPIED") return status === "OCCUPIED";
  if (filter === "CLEANING") return status === "DIRTY" || status === "CLEANING";
  if (filter === "OUT_OF_SERVICE")
    return status === "MAINTENANCE" || status === "OUT_OF_ORDER";
  if (filter === "RESERVED") return status === "RESERVED";
  return true;
}

function roomTileSurface(status: RoomStatus): string {
  switch (status) {
    case "AVAILABLE":
    case "READY":
      return "border-success/25 bg-success-bg/30 hover:border-success/55";
    case "OCCUPIED":
      return "border-accent-300/75 bg-accent-50/55 hover:border-accent-400";
    case "DIRTY":
      return "border-warning/30 bg-warning-bg/35 hover:border-warning/55";
    case "CLEANING":
    case "RESERVED":
      return "border-info/25 bg-info-bg/30 hover:border-info/55";
    case "MAINTENANCE":
    case "OUT_OF_ORDER":
      return "border-danger/25 bg-danger-bg/25";
    default:
      return "border-border bg-surface-secondary/50";
  }
}

function compareFloors(a: string, b: string): number {
  if (a === "Other" && b !== "Other") return 1;
  if (b === "Other" && a !== "Other") return -1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function matchesReservationRoom(res: ResRow, room: Room): boolean {
  if (res.roomId === room.id) return true;
  return res.roomNumbers
    .split(",")
    .map((part) => part.trim())
    .includes(room.number);
}

function matchesStaySearch(res: ResRow, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    res.guestName.toLowerCase().includes(q) ||
    res.code.toLowerCase().includes(q) ||
    res.roomNumbers.toLowerCase().includes(q)
  );
}

function FolioSummaries({
  reservation,
  onSelect,
}: {
  reservation: ResRow;
  onSelect: (id: string) => void;
}) {
  const folios = reservation.folioSummaries ?? [];
  if (folios.length === 0 || (folios.length === 1 && !folios[0].isClosed)) return null;
  return (
    <div className="mt-3 space-y-2" aria-label="Reservation folios">
      <p className="text-xs font-semibold text-navy">All folios (shown separately)</p>
      {folios.map((folio, index) => (
        <div
          key={folio.id}
          className="rounded-control border border-border bg-surface px-2.5 py-2 text-xs tabular-nums"
        >
          <p className="font-medium text-navy">
            Folio {index + 1} · {folio.isClosed ? "Closed" : "Open"}
          </p>
          <p className="mt-0.5 text-text-secondary">
            Charges {money(folio.required)} · Paid {money(folio.paid)} · Balance{" "}
            {money(folio.balance)}
          </p>
          <button
            type="button"
            className="mt-1 font-semibold text-primary-700 underline hover:text-primary-800"
            onClick={() => onSelect(folio.id)}
          >
            View folio {index + 1}
          </button>
        </div>
      ))}
      <p className="text-xs text-text-secondary">
        Review every folio before checkout; balances are rechecked by the server.
      </p>
    </div>
  );
}

export default function FrontDeskClient({
  activeTenantId,
  activeUserId,
  currentUserRole,
  currency,
  financialRevisionsEnabled = false,
  arrivals,
  departures,
  inHouse,
  availableRoomsCount,
  roomTypes,
  rooms,
}: {
  activeTenantId: string;
  activeUserId: string;
  currentUserRole: HotelRole;
  currency: string;
  financialRevisionsEnabled?: boolean;
  arrivals: ResRow[];
  departures: ResRow[];
  inHouse: ResRow[];
  availableRoomsCount: number;
  roomTypes: { id: string; name: string; baseRate: number; mealPlan: string | null }[];
  rooms: Room[];
}) {
  const router = useRouter();
  const canManageStays = hasRole(currentUserRole, ROLE_GROUPS.GUEST_STAYS);
  const canOverrideBalance = hasRole(currentUserRole, ROLE_GROUPS.MANAGEMENT);
  const [error, setError] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInRoomId, setWalkInRoomId] = useState<string | null>(null);
  const [checkInReservation, setCheckInReservation] = useState<ResRow | null>(null);
  const [extendReservation, setExtendReservation] = useState<ResRow | null>(null);
  const [repriceReservation, setRepriceReservation] = useState<ResRow | null>(null);
  const [openFolio, setOpenFolio] = useState<{
    folioId: string;
    reservationId: string;
  } | null>(null);
  const [roomFilter, setRoomFilter] = useState<RoomFilter>("ALL");
  const [stayQuery, setStayQuery] = useState("");

  const roomSummary = useMemo(() => summariseRooms(rooms), [rooms]);

  const roomStatusCounts = useMemo(() => {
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
    () => rooms.filter((room) => matchesRoomFilter(room.status, roomFilter)),
    [rooms, roomFilter]
  );

  const floorEntries = useMemo(() => {
    const grouped = filteredRooms.reduce<Record<string, Room[]>>((acc, room) => {
      const floor = (room.floor ?? "").trim() || "Other";
      (acc[floor] ??= []).push(room);
      return acc;
    }, {});
    return Object.entries(grouped)
      .sort(([left], [right]) => compareFloors(left, right))
      .map(([floor, floorRooms]) => ({
        floor,
        label:
          floor === "Other"
            ? "Unassigned Floor"
            : /^floor\b/i.test(floor)
              ? floor
              : `Floor ${floor}`,
        rooms: [...floorRooms].sort((a, b) =>
          a.number.localeCompare(b.number, undefined, { numeric: true })
        ),
      }));
  }, [filteredRooms]);

  const compactMultiFloorGrid =
    floorEntries.length > 1 &&
    floorEntries.every((entry) => entry.rooms.length <= 3);

  const normalizedQuery = stayQuery.trim();
  const filteredArrivals = useMemo(
    () => arrivals.filter((r) => matchesStaySearch(r, normalizedQuery)),
    [arrivals, normalizedQuery]
  );
  const filteredDepartures = useMemo(
    () => departures.filter((r) => matchesStaySearch(r, normalizedQuery)),
    [departures, normalizedQuery]
  );
  const filteredInHouse = useMemo(
    () => inHouse.filter((r) => matchesStaySearch(r, normalizedQuery)),
    [inHouse, normalizedQuery]
  );

  const filterTabs: Array<{
    id: RoomFilter;
    label: string;
    count: number;
    dotClass?: string;
  }> = [
    { id: "ALL", label: "All", count: roomStatusCounts.total },
    { id: "READY", label: "Ready", count: roomStatusCounts.ready, dotClass: "bg-success" },
    {
      id: "OCCUPIED",
      label: "Occupied",
      count: roomStatusCounts.occupied,
      dotClass: "bg-accent-500",
    },
    { id: "CLEANING", label: "Cleaning", count: roomStatusCounts.cleaning, dotClass: "bg-info" },
    {
      id: "OUT_OF_SERVICE",
      label: "Out of Service",
      count: roomStatusCounts.outOfService,
      dotClass: "bg-danger",
    },
    ...(roomStatusCounts.reserved > 0
      ? [
          {
            id: "RESERVED" as const,
            label: "Reserved",
            count: roomStatusCounts.reserved,
            dotClass: "bg-primary-500",
          },
        ]
      : []),
  ];

  function refresh() {
    router.refresh();
  }

  function findActiveStayForRoom(room: Room): ResRow | undefined {
    return (
      departures.find((r) => matchesReservationRoom(r, room)) ??
      inHouse.find((r) => matchesReservationRoom(r, room))
    );
  }

  function findArrivalForRoom(room: Room): ResRow | undefined {
    return arrivals.find((r) => matchesReservationRoom(r, room));
  }

  function handleRoomClick(room: Room) {
    setError(null);
    const activeStay = findActiveStayForRoom(room);
    if (activeStay) {
      if (activeStay.openFolioId) {
        setOpenFolio({ folioId: activeStay.openFolioId, reservationId: activeStay.id });
      } else {
        setError(`No open folio found for Room ${room.number}.`);
      }
      return;
    }

    const arrivalStay = findArrivalForRoom(room);
    if (arrivalStay && canManageStays) {
      setCheckInReservation(arrivalStay);
      return;
    }

    if (isBookableToday(room.status) && canManageStays) {
      setWalkInRoomId(room.id);
      setWalkInOpen(true);
    }
  }

  return (
    <div className="space-y-6">
      <p className="rounded-control border border-warning/25 bg-warning-bg/45 px-3.5 py-2 text-xs text-text-primary">
        Historical folio and payment currency is not reliably recorded; amounts may combine currencies. Verify before accepting payment or checkout; no conversion is performed.
      </p>

      {/* Header & Quick Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <WorkspaceHeading section="Operations">Front Desk</WorkspaceHeading>
          <p className="mt-1 text-sm text-text-secondary">
            Manage arrivals, departures, and in-house guests.
          </p>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-text-secondary tabular-nums">
            <span className="font-semibold text-primary-700">
              {availableRoomsCount}{" "}
              {availableRoomsCount === 1 ? "room" : "rooms"} available today
            </span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span>Standard check-out 10:00 AM</span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span>{inHouse.length} in-house</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-64 sm:flex-initial">
            <Search
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
            />
            <input
              type="search"
              value={stayQuery}
              onChange={(e) => setStayQuery(e.target.value)}
              aria-label="Filter front desk stays"
              placeholder="Filter guest, room, or code..."
              className="w-full rounded-control border border-border bg-surface py-2 pl-9 pr-8 text-sm text-text-primary placeholder:text-text-muted focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
            />
            {stayQuery && (
              <button
                type="button"
                onClick={() => setStayQuery("")}
                aria-label="Clear stay filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-navy"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {canManageStays && (
            <button
              type="button"
              onClick={() => {
                setWalkInRoomId(null);
                setWalkInOpen(true);
              }}
              className="btn-primary shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <UserPlus size={17} /> Walk-in
            </button>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-control border border-danger/25 bg-danger-bg/60 px-4 py-3 text-sm text-danger"
        >
          {error}
        </p>
      )}

      {/* Room Status Board */}
      <section aria-label="Room Status" className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="text-lg font-bold text-navy">Room Status</h2>
              <span className="text-xs font-semibold text-text-secondary tabular-nums">
                {roomStatusCounts.occupied} / {roomStatusCounts.total} occupied
              </span>
            </div>
            <p className="mt-0.5 text-xs text-text-secondary">
              <span className="tabular-nums">{roomSummary.bookable}</span> of{" "}
              <span className="tabular-nums">{roomSummary.total}</span> rooms free and clean right now · Click an occupied, arriving, or ready room to act
            </p>
          </div>
          <button
            type="button"
            onClick={refresh}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            <RefreshCw size={13} aria-hidden="true" /> Refresh
          </button>
        </div>

        {/* Status Filter Tabs */}
        <div
          role="group"
          aria-label="Filter room board by status"
          className="mt-4 flex flex-wrap items-center gap-2"
        >
          {filterTabs.map((tab) => {
            const active = roomFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRoomFilter(tab.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 rounded-pill border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? "border-navy bg-navy text-white shadow-sm"
                    : "border-border bg-surface-secondary/70 text-text-secondary hover:border-primary-300 hover:text-navy"
                }`}
              >
                {tab.dotClass && (
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? "bg-white" : tab.dotClass
                    }`}
                  />
                )}
                <span>{tab.label}</span>
                <span
                  className={`tabular-nums ${
                    active ? "text-white/85" : "text-text-muted"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-4">
          {floorEntries.length === 0 ? (
            <div className="py-6 text-center">
              <p className="text-sm font-medium text-text-primary">
                No rooms match this status filter.
              </p>
              <button
                type="button"
                onClick={() => setRoomFilter("ALL")}
                className="btn-secondary mt-2.5 text-xs"
              >
                Show All Rooms
              </button>
            </div>
          ) : (
            <div
              className={
                compactMultiFloorGrid
                  ? "grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3"
                  : "space-y-4"
              }
            >
              {floorEntries.map((group) => (
                <div key={group.floor} className="space-y-2">
                  <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-1">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
                      {group.label}
                    </p>
                    <span className="text-[11px] font-medium text-text-muted tabular-nums">
                      {group.rooms.length}{" "}
                      {group.rooms.length === 1 ? "room" : "rooms"}
                    </span>
                  </div>

                  <div
                    className={
                      compactMultiFloorGrid
                        ? "grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                        : "grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
                    }
                  >
                    {group.rooms.map((room) => {
                      const activeStay = findActiveStayForRoom(room);
                      const arrivalStay = findArrivalForRoom(room);
                      const isActionable = Boolean(
                        activeStay ||
                          (arrivalStay && canManageStays) ||
                          (isBookableToday(room.status) && canManageStays)
                      );
                      const subLabel =
                        activeStay?.guestName ??
                        (arrivalStay ? `Arrival: ${arrivalStay.guestName}` : room.roomTypeName);

                      const content = (
                        <>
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
                          <p className="mt-1 text-xs font-semibold text-navy/90 truncate">
                            {ROOM_STATUS_LABELS[room.status]}
                          </p>
                          <p className="mt-0.5 text-[11px] text-text-secondary truncate">
                            {subLabel}
                          </p>
                        </>
                      );

                      if (isActionable) {
                        return (
                          <button
                            key={room.id}
                            type="button"
                            onClick={() => handleRoomClick(room)}
                            title={ROOM_STATUS_HINTS[room.status]}
                            className={`flex flex-col justify-between rounded-control border p-3 text-left transition-all duration-150 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600/40 ${roomTileSurface(
                              room.status
                            )}`}
                          >
                            {content}
                          </button>
                        );
                      }

                      return (
                        <div
                          key={room.id}
                          title={ROOM_STATUS_HINTS[room.status]}
                          className={`flex flex-col justify-between rounded-control border p-3 text-left ${roomTileSurface(
                            room.status
                          )}`}
                        >
                          {content}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Arrivals, Departures, In-house Queues */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Arrivals */}
        <section aria-label="Arrivals" className="card flex flex-col p-5">
          <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
            <div>
              <h2 className="text-base font-bold text-navy">Arrivals</h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Guests checking in today
              </p>
            </div>
            <span className="flex h-7 min-w-7 items-center justify-center rounded-pill bg-primary-50 px-2 text-xs font-bold text-primary-700 tabular-nums">
              {filteredArrivals.length}
            </span>
          </div>

          <div className="space-y-3">
            {filteredArrivals.map((r) => (
              <div
                key={r.id}
                className="rounded-control border border-border bg-surface-secondary/35 p-4 transition-colors hover:border-primary-300"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-navy truncate">{r.guestName}</p>
                  <p className="mt-1 text-xs text-text-secondary tabular-nums">
                    Room {r.roomNumbers}{" "}
                    <span aria-hidden="true" className="mx-1 text-text-muted">
                      ·
                    </span>{" "}
                    <span className="font-mono">{r.code}</span>
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between border-y border-border/70 py-2 text-xs tabular-nums">
                  <span className="text-text-secondary">Accommodation required</span>
                  <span className="font-semibold text-navy">
                    {money(r.requiredAmount)}
                  </span>
                </div>

                {canManageStays && (
                  <div
                    className={
                      canOverrideBalance
                        ? "mt-3.5 grid grid-cols-2 gap-2"
                        : "mt-3.5"
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setCheckInReservation(r);
                      }}
                      className="btn-primary w-full text-xs"
                    >
                      Check In
                    </button>
                    {canOverrideBalance && (
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setRepriceReservation(r);
                        }}
                        className="btn-secondary w-full text-xs"
                      >
                        Reprice
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}

            {filteredArrivals.length === 0 && (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-text-primary">
                  {normalizedQuery ? "No matching arrivals" : "No arrivals today"}
                </p>
                <p className="mt-1 text-xs text-text-secondary">
                  {normalizedQuery
                    ? "Try clearing your search filter."
                    : "You’re all caught up."}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Departures */}
        <section aria-label="Departures" className="card flex flex-col p-5">
          <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
            <div>
              <h2 className="text-base font-bold text-navy">Departures</h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Guests checking out today
              </p>
            </div>
            <span className="flex h-7 min-w-7 items-center justify-center rounded-pill bg-accent-50 px-2 text-xs font-bold text-accent-700 tabular-nums">
              {filteredDepartures.length}
            </span>
          </div>

          <div className="space-y-3">
            {filteredDepartures.map((r) => (
              <div
                key={r.id}
                className="rounded-control border border-border bg-surface-secondary/35 p-4 transition-colors hover:border-primary-300"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-navy truncate">{r.guestName}</p>
                  <p className="mt-1 text-xs text-text-secondary tabular-nums">
                    Room {r.roomNumbers}{" "}
                    <span aria-hidden="true" className="mx-1 text-text-muted">
                      ·
                    </span>{" "}
                    <span className="font-mono">{r.code}</span>
                  </p>
                </div>

                {(r.folioSummaries?.length ?? 0) > 1 && (
                  <p className="mt-2.5 text-xs text-text-secondary">
                    Summary below is for the first open folio only.
                  </p>
                )}

                <div className="mt-3 grid grid-cols-3 gap-2 border-y border-border/70 py-2 text-xs tabular-nums">
                  <div>
                    <p className="text-text-muted">Required</p>
                    <p className="mt-0.5 font-semibold text-navy">
                      {money(r.requiredAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-muted">Paid</p>
                    <p className="mt-0.5 font-semibold text-success">
                      {money(r.paidAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-muted">Balance</p>
                    <p
                      className={`mt-0.5 font-semibold ${
                        r.balance > 0 ? "text-danger" : "text-success"
                      }`}
                    >
                      {money(r.balance)}
                    </p>
                  </div>
                </div>

                <FolioSummaries
                  reservation={r}
                  onSelect={(folioId) =>
                    setOpenFolio({ folioId, reservationId: r.id })
                  }
                />

                <button
                  type="button"
                  onClick={() =>
                    r.openFolioId
                      ? setOpenFolio({
                          folioId: r.openFolioId,
                          reservationId: r.id,
                        })
                      : setError("No open folio found for this reservation.")
                  }
                  className="btn-primary mt-3.5 w-full text-xs"
                >
                  View Folio / Check Out
                </button>
              </div>
            ))}

            {filteredDepartures.length === 0 && (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-text-primary">
                  {normalizedQuery ? "No matching departures" : "No departures today"}
                </p>
                <p className="mt-1 text-xs text-text-secondary">
                  {normalizedQuery
                    ? "Try clearing your search filter."
                    : "No check-outs are scheduled."}
                </p>
              </div>
            )}
          </div>
        </section>

        {/* In-house Guests */}
        <section aria-label="In-house Guests" className="card flex flex-col p-5">
          <div className="mb-4 flex items-center justify-between border-b border-border pb-3">
            <div>
              <h2 className="text-base font-bold text-navy">In-house Guests</h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Currently staying at the hotel
              </p>
            </div>
            <span className="flex h-7 min-w-7 items-center justify-center rounded-pill bg-info-bg px-2 text-xs font-bold text-info tabular-nums">
              {filteredInHouse.length}
            </span>
          </div>

          <div className="space-y-3">
            {filteredInHouse.map((r) => (
              <div
                key={r.id}
                className="rounded-control border border-border bg-surface-secondary/35 p-4 transition-colors hover:border-primary-300"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-navy truncate">{r.guestName}</p>
                  <p className="mt-1 text-xs text-text-secondary tabular-nums">
                    Room {r.roomNumbers}{" "}
                    <span aria-hidden="true" className="mx-1 text-text-muted">
                      ·
                    </span>{" "}
                    until {formatDisplayDate(r.checkOutDate)}
                  </p>
                </div>

                {(r.folioSummaries?.length ?? 0) > 1 && (
                  <p className="mt-2.5 text-xs text-text-secondary">
                    Summary below is for the first open folio only.
                  </p>
                )}

                <div className="mt-3 grid grid-cols-3 gap-2 border-y border-border/70 py-2 text-xs tabular-nums">
                  <div>
                    <p className="text-text-muted">Required</p>
                    <p className="mt-0.5 font-semibold text-navy">
                      {money(r.requiredAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-muted">Paid</p>
                    <p className="mt-0.5 font-semibold text-success">
                      {money(r.paidAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-text-muted">Balance</p>
                    <p
                      className={`mt-0.5 font-semibold ${
                        r.balance > 0 ? "text-danger" : "text-success"
                      }`}
                    >
                      {money(r.balance)}
                    </p>
                  </div>
                </div>

                <FolioSummaries
                  reservation={r}
                  onSelect={(folioId) =>
                    setOpenFolio({ folioId, reservationId: r.id })
                  }
                />

                <div
                  className={`mt-3.5 grid gap-2 ${
                    canManageStays ? "grid-cols-2" : "grid-cols-1"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      r.openFolioId
                        ? setOpenFolio({
                            folioId: r.openFolioId,
                            reservationId: r.id,
                          })
                        : setError("No open folio found for this reservation.")
                    }
                    className="btn-secondary w-full text-xs"
                  >
                    View Folio
                  </button>
                  {canManageStays && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setExtendReservation(r);
                      }}
                      className="btn-primary w-full text-xs"
                    >
                      Add Days
                    </button>
                  )}
                </div>
              </div>
            ))}

            {filteredInHouse.length === 0 && (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-text-primary">
                  {normalizedQuery
                    ? "No matching in-house guests"
                    : "No guests currently in-house"}
                </p>
                <p className="mt-1 text-xs text-text-secondary">
                  {normalizedQuery
                    ? "Try clearing your search filter."
                    : "Active stays will appear here."}
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {canManageStays && walkInOpen && rooms.length > 0 && (
        <CreateReservationModal
          rooms={rooms}
          roomTypes={roomTypes}
          defaultRoomId={walkInRoomId ?? rooms[0].id}
          defaultDate={new Date()}
          currency={currency}
          hotelId={activeTenantId}
          actorId={activeUserId}
          canApplyDiscount={canOverrideBalance}
          onClose={() => {
            setWalkInOpen(false);
            setWalkInRoomId(null);
          }}
          onCreated={() => refresh()}
          onError={setError}
        />
      )}

      {checkInReservation && (
        <CheckInModal
          currency={currency}
          reservation={checkInReservation}
          rooms={rooms.map((room) => ({
            id: room.id,
            number: room.number,
            status: room.status,
          }))}
          onClose={() => setCheckInReservation(null)}
          onCheckedIn={(folioId) => {
            refresh();
            setOpenFolio({ folioId, reservationId: checkInReservation.id });
          }}
        />
      )}

      {extendReservation && (
        <ExtendStayModal
          reservation={extendReservation}
          hotelId={activeTenantId}
          actorId={activeUserId}
          currency={currency}
          onClose={() => setExtendReservation(null)}
          onExtended={(folioId) => {
            refresh();
            setOpenFolio({ folioId, reservationId: extendReservation.id });
          }}
        />
      )}

      {repriceReservation && (
        <RepriceDialog
          reservation={repriceReservation}
          currency={currency}
          onClose={() => setRepriceReservation(null)}
          onRepriced={(message) => {
            refresh();
            setError(message);
          }}
        />
      )}

      {openFolio && (
        <FolioModal
          currency={currency}
          key={`${activeTenantId}:${activeUserId}:${openFolio.folioId}`}
          activeTenantId={activeTenantId}
          activeUserId={activeUserId}
          folioId={openFolio.folioId}
          reservationId={openFolio.reservationId}
          financialRevisionsEnabled={financialRevisionsEnabled}
          folioSummaries={[...departures, ...inHouse].find(
            (reservation) => reservation.id === openFolio.reservationId
          )?.folioSummaries}
          canCheckout={canManageStays}
          canOverrideBalance={canOverrideBalance}
          onClose={() => {
            setOpenFolio(null);
            refresh();
          }}
          onDone={refresh}
        />
      )}
    </div>
  );
}
