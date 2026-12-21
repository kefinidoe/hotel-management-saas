"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BedDouble,
  ClipboardList,
  Clock,
  FileText,
  LogIn,
  LogOut,
  Plus,
  Search,
  UserPlus,
  X,
} from "lucide-react";
import {
  downloadBookingConfirmationPdf,
  downloadRegistrationCardPdf,
} from "@/lib/receipt-pdf";
import type { HotelRole, RoomStatus } from "@prisma/client";
import CreateReservationModal from "@/components/reservations/CreateReservationModal";
import FolioModal from "./FolioModal";
import CheckInModal from "./CheckInModal";
import RepriceDialog from "@/components/reservations/RepriceDialog";
import ExtendStayModal from "./ExtendStayModal";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";
import { calendarDayInTimeZone, calendarDayToUtcDate, formatDisplayDate, localIsoDay } from "@/lib/dates";

type ResRow = {
  id: string;
  code: string;
  status?: string | null;
  guestName: string;
  guestPhone?: string | null;
  guestEmail?: string | null;
  guestIdNumber?: string | null;
  guestNationality?: string | null;
  guestVehicleRegistration?: string | null;
  adults?: number | null;
  children?: number | null;
  reservationNotes?: string | null;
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
  extensionPricing?:
    | {
        roomNightlyRate: number;
        mealNightlyRate: number;
        mealLabel: string | null;
        totalNightlyRate: number;
      }
    | {
        error: string;
      };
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

type QueueTab = "arrivals" | "departures" | "inHouse";

function money(value: number) {
  return `${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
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

function FinancialSummary({
  requiredAmount,
  paidAmount,
  balance,
  showPayments = true,
}: {
  requiredAmount: number;
  paidAmount: number;
  balance: number;
  showPayments?: boolean;
}) {
  return (
    <div className="mt-4 rounded-control border border-border/80 bg-surface-secondary/35 px-4 py-3 text-xs tabular-nums">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wide text-text-muted">
          Required
        </span>
        <span className="font-semibold text-navy">{money(requiredAmount)}</span>
      </div>

      {showPayments && (
        <>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="font-semibold uppercase tracking-wide text-text-muted">
              Paid
            </span>
            <span className="font-semibold text-success">{money(paidAmount)}</span>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/80 pt-2.5">
            <span className="font-semibold uppercase tracking-wide text-text-muted">
              Balance
            </span>
            <span
              className={`text-sm font-bold ${
                balance > 0 ? "text-danger" : "text-success"
              }`}
            >
              {money(balance)}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

export default function FrontDeskClient({
  activeTenantId,
  activeUserId,
  currentUserRole,
  currency,
  hotelName,
  hotelTimezone,
  businessDate,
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
  hotelName?: string;
  hotelTimezone?: string;
  businessDate?: string;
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
  const [downloadingDocKey, setDownloadingDocKey] = useState<string | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [checkInReservation, setCheckInReservation] = useState<ResRow | null>(null);
  const [extendReservation, setExtendReservation] = useState<ResRow | null>(null);
  const [repriceReservation, setRepriceReservation] = useState<ResRow | null>(null);
  const [openFolio, setOpenFolio] = useState<{
    folioId: string;
    reservationId: string;
  } | null>(null);
  const [stayQuery, setStayQuery] = useState("");
  const [activeTab, setActiveTab] = useState<QueueTab>(() => {
    if (arrivals.length > 0) return "arrivals";
    if (departures.length > 0) return "departures";
    if (inHouse.length > 0) return "inHouse";
    return "arrivals";
  });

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

  function refresh() {
    router.refresh();
  }

  async function handleDownloadDocument(
    reservation: ResRow,
    kind: "confirmation" | "registration"
  ) {
    const key = `${reservation.id}:${kind}`;
    if (downloadingDocKey === key) return;
    setDownloadingDocKey(key);
    setError(null);
    try {
      if (kind === "confirmation") {
        await downloadBookingConfirmationPdf({
          hotelName,
          reservationCode: reservation.code,
          guestName: reservation.guestName,
          guestPhone: reservation.guestPhone,
          guestEmail: reservation.guestEmail,
          status:
            reservation.status ??
            (activeTab === "inHouse" || activeTab === "departures"
              ? "CHECKED_IN"
              : "CONFIRMED"),
          checkInDate: reservation.checkInDate,
          checkOutDate: reservation.checkOutDate,
          roomNumbers: reservation.roomNumbers,
          adults: reservation.adults,
          children: reservation.children,
          currency,
          pricingLines: reservation.pricingLines,
          requiredAmount: reservation.requiredAmount,
          paidAmount: reservation.paidAmount,
          balance: reservation.balance,
          notes: reservation.reservationNotes,
        });
      } else {
        await downloadRegistrationCardPdf({
          hotelName,
          reservationCode: reservation.code,
          guestName: reservation.guestName,
          guestPhone: reservation.guestPhone,
          guestEmail: reservation.guestEmail,
          idNumber: reservation.guestIdNumber,
          nationality: reservation.guestNationality,
          vehicleRegistration: reservation.guestVehicleRegistration,
          checkInDate: reservation.checkInDate,
          checkOutDate: reservation.checkOutDate,
          roomNumbers: reservation.roomNumbers,
          adults: reservation.adults,
          children: reservation.children,
          currency,
          requiredAmount: reservation.requiredAmount,
          paidAmount: reservation.paidAmount,
          balance: reservation.balance,
          notes: reservation.reservationNotes,
        });
      }
    } catch {
      setError(
        kind === "confirmation"
          ? "Could not generate the booking confirmation PDF. Please try again."
          : "Could not generate the guest registration card PDF. Please try again."
      );
    } finally {
      setDownloadingDocKey((current) => (current === key ? null : current));
    }
  }

  const tabs: Array<{
    id: QueueTab;
    label: string;
    count: number;
    icon: typeof LogIn;
    activeClass: string;
    badgeActiveClass: string;
  }> = [
    {
      id: "arrivals",
      label: "Arrivals",
      count: filteredArrivals.length,
      icon: LogIn,
      activeClass: "bg-navy/5 text-navy ring-1 ring-navy/15 shadow-sm",
      badgeActiveClass: "bg-surface text-navy shadow-sm",
    },
    {
      id: "departures",
      label: "Departures",
      count: filteredDepartures.length,
      icon: LogOut,
      activeClass: "bg-accent-50 text-accent-700 ring-1 ring-accent-300/70 shadow-sm",
      badgeActiveClass: "bg-surface text-accent-700 shadow-sm",
    },
    {
      id: "inHouse",
      label: "In-house",
      count: filteredInHouse.length,
      icon: BedDouble,
      activeClass: "bg-primary-50 text-primary-700 ring-1 ring-primary-200 shadow-sm",
      badgeActiveClass: "bg-surface text-primary-700 shadow-sm",
    },
  ];

  const activeRows =
    activeTab === "arrivals"
      ? filteredArrivals
      : activeTab === "departures"
        ? filteredDepartures
        : filteredInHouse;

  const activeTabLabel =
    activeTab === "arrivals"
      ? "Arrivals"
      : activeTab === "departures"
        ? "Departures"
        : "In-house";

  const emptyStateCopy = useMemo(() => {
    if (normalizedQuery) {
      if (activeTab === "arrivals") {
        return {
          title: "No matching arrivals",
          description: "Try clearing your search filter.",
        };
      }
      if (activeTab === "departures") {
        return {
          title: "No matching departures",
          description: "Try clearing your search filter.",
        };
      }
      return {
        title: "No matching in-house guests",
        description: "Try clearing your search filter.",
      };
    }

    if (activeTab === "arrivals") {
      return {
        title: "No guests found",
        description: "There are no arrivals scheduled.",
      };
    }
    if (activeTab === "departures") {
      return {
        title: "No guests found",
        description: "There are no departures scheduled.",
      };
    }
    return {
      title: "No guests found",
      description: "No guests are currently in-house.",
    };
  }, [activeTab, normalizedQuery]);

  const EmptyIcon =
    activeTab === "arrivals"
      ? LogIn
      : activeTab === "departures"
        ? LogOut
        : BedDouble;

  return (
    <div className="space-y-6">
      <p className="rounded-control border border-warning/25 bg-warning-bg/45 px-3.5 py-2 text-xs text-text-primary">
        Historical folio and payment currency is not reliably recorded; amounts may combine currencies. Verify before accepting payment or checkout; no conversion is performed.
      </p>

      {/* Header & Primary Action */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <WorkspaceHeading section="Operations">Front Desk</WorkspaceHeading>
          <p className="mt-1 text-sm text-text-secondary">
            Manage daily operations and guest movements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 rounded-control border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-navy shadow-card tabular-nums">
            <BedDouble size={16} aria-hidden="true" className="text-primary-700" />
            <span>
              {availableRoomsCount}{" "}
              {availableRoomsCount === 1 ? "Room" : "Rooms"} Available
            </span>
          </div>

          {canManageStays && (
            <button
              type="button"
              onClick={() => setWalkInOpen(true)}
              className="btn-primary shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
            >
              <UserPlus size={17} aria-hidden="true" /> Walk-in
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

      {/* Segmented Queue Tabs & Live Search */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div
          role="tablist"
          aria-label="Front desk queues"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-card border border-border bg-surface p-1.5 shadow-card"
        >
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`frontdesk-tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls="frontdesk-queue-panel"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-control px-3.5 py-2 text-sm font-semibold transition-all whitespace-nowrap ${
                  isSelected
                    ? tab.activeClass
                    : "text-text-secondary hover:bg-surface-secondary/70 hover:text-navy"
                }`}
              >
                <TabIcon size={16} aria-hidden="true" />
                <span>{tab.label}</span>
                <span
                  className={`inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-xs font-bold tabular-nums ${
                    isSelected
                      ? tab.badgeActiveClass
                      : "bg-surface-secondary text-text-muted"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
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
      </div>

      {/* Active Queue Panel */}
      <section
        role="tabpanel"
        id="frontdesk-queue-panel"
        aria-labelledby={`frontdesk-tab-${activeTab}`}
        aria-label={activeTabLabel}
      >
        {activeRows.length === 0 ? (
          <div className="rounded-card border border-dashed border-border bg-surface/90 px-6 py-16 text-center shadow-card">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-card bg-surface-secondary text-text-muted">
              <EmptyIcon size={24} aria-hidden="true" />
            </div>
            <p className="mt-4 text-base font-semibold text-navy">
              {emptyStateCopy.title}
            </p>
            <p className="mt-1 text-sm text-text-secondary">
              {emptyStateCopy.description}
            </p>
            {normalizedQuery && (
              <button
                type="button"
                onClick={() => setStayQuery("")}
                className="btn-secondary mt-4 text-xs"
              >
                Clear search filter
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {activeRows.map((r) => {
              const IconBadge =
                activeTab === "arrivals"
                  ? LogIn
                  : activeTab === "departures"
                    ? LogOut
                    : BedDouble;
              const iconContainerClass =
                activeTab === "arrivals"
                  ? "bg-navy/5 text-navy"
                  : activeTab === "departures"
                    ? "bg-accent-50 text-accent-700"
                    : "bg-primary-50 text-primary-700";

              return (
                <article
                  key={r.id}
                  className="card flex flex-col justify-between p-5 transition-colors hover:border-primary-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-base font-bold uppercase tracking-tight text-navy">
                          {r.guestName}
                        </h3>
                        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-text-secondary tabular-nums">
                          <span className="inline-flex items-center rounded-md bg-surface-secondary px-2 py-0.5 font-semibold text-navy">
                            Room {r.roomNumbers}
                          </span>
                          <span className="font-mono text-text-muted">{r.code}</span>
                        </p>
                      </div>

                      <div
                        aria-hidden="true"
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-control ${iconContainerClass}`}
                      >
                        <IconBadge size={17} />
                      </div>
                    </div>

                    <div className="mt-3.5 flex items-center gap-2 rounded-control border border-border/80 bg-surface-secondary/45 px-3 py-2 text-xs text-text-secondary tabular-nums">
                      <Clock size={14} aria-hidden="true" className="shrink-0 text-text-muted" />
                      {activeTab === "departures" ? (
                        <span>Standard check-out 10:00 AM</span>
                      ) : activeTab === "inHouse" ? (
                        <span>Until {formatDisplayDate(r.checkOutDate)}</span>
                      ) : (
                        <span>
                          {formatDisplayDate(r.checkInDate)} –{" "}
                          {formatDisplayDate(r.checkOutDate)}
                        </span>
                      )}
                    </div>

                    {(r.folioSummaries?.length ?? 0) > 1 && (
                      <p className="mt-2.5 text-xs text-text-secondary">
                        Summary below is for the first open folio only.
                      </p>
                    )}

                    <FinancialSummary
                      requiredAmount={r.requiredAmount}
                      paidAmount={r.paidAmount}
                      balance={r.balance}
                      showPayments={activeTab !== "arrivals" || r.paidAmount > 0}
                    />

                    {activeTab !== "arrivals" && (
                      <FolioSummaries
                        reservation={r}
                        onSelect={(folioId) =>
                          setOpenFolio({ folioId, reservationId: r.id })
                        }
                      />
                    )}
                  </div>

                  {/* Card Documents */}
                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
                    <button
                      type="button"
                      disabled={downloadingDocKey !== null}
                      onClick={() => void handleDownloadDocument(r, "confirmation")}
                      aria-label={`Confirmation PDF for ${r.guestName}`}
                      className="btn-secondary flex-1 px-2.5 py-1.5 text-xs whitespace-nowrap"
                    >
                      <FileText size={14} aria-hidden="true" />
                      {downloadingDocKey === `${r.id}:confirmation`
                        ? "Preparing..."
                        : "Confirmation PDF"}
                    </button>
                    {activeTab !== "departures" && (
                      <button
                        type="button"
                        disabled={downloadingDocKey !== null}
                        onClick={() => void handleDownloadDocument(r, "registration")}
                        aria-label={`Registration Card for ${r.guestName}`}
                        className="btn-secondary flex-1 px-2.5 py-1.5 text-xs whitespace-nowrap"
                      >
                        <ClipboardList size={14} aria-hidden="true" />
                        {downloadingDocKey === `${r.id}:registration`
                          ? "Preparing..."
                          : "Registration Card"}
                      </button>
                    )}
                  </div>

                  {/* Card Actions */}
                  {activeTab === "arrivals" && canManageStays && (
                    <div className="mt-4 flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setCheckInReservation(r);
                        }}
                        className="btn-primary w-full"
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
                          className="btn-secondary w-full"
                        >
                          Reprice
                        </button>
                      )}
                    </div>
                  )}

                  {activeTab === "departures" && (
                    <div className="mt-4">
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
                        className="inline-flex w-full items-center justify-center gap-2 rounded-control bg-accent-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-accent-700"
                      >
                        View Folio / Check Out
                      </button>
                    </div>
                  )}

                  {activeTab === "inHouse" && (
                    <div className="mt-4 flex flex-col gap-2">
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
                        className="btn-secondary w-full"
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
                          className="btn-primary w-full"
                        >
                          <Plus size={16} aria-hidden="true" /> Add Days
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {canManageStays && walkInOpen && rooms.length > 0 && (() => {
        const walkInDay = hotelTimezone
          ? calendarDayInTimeZone(hotelTimezone)
          : businessDate ?? localIsoDay(new Date());
        return (
          <CreateReservationModal
            rooms={rooms}
            roomTypes={roomTypes}
            defaultRoomId={rooms[0].id}
            defaultDate={calendarDayToUtcDate(walkInDay)}
            businessDate={walkInDay}
            currency={currency}
            hotelId={activeTenantId}
            actorId={activeUserId}
            canApplyDiscount={canOverrideBalance}
            onClose={() => setWalkInOpen(false)}
            onCreated={() => {
              setActiveTab("arrivals");
              setStayQuery("");
              refresh();
            }}
            onError={setError}
          />
        );
      })()}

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

      {openFolio && (() => {
        const selectedReservation = [...departures, ...inHouse].find(
          (reservation) => reservation.id === openFolio.reservationId
        );
        return (
        <FolioModal
          currency={currency}
          hotelName={hotelName}
          reservationCode={selectedReservation?.code ?? null}
          roomNumbers={selectedReservation?.roomNumbers ?? null}
          key={`${activeTenantId}:${activeUserId}:${openFolio.folioId}`}
          activeTenantId={activeTenantId}
          activeUserId={activeUserId}
          folioId={openFolio.folioId}
          reservationId={openFolio.reservationId}
          financialRevisionsEnabled={financialRevisionsEnabled}
          folioSummaries={selectedReservation?.folioSummaries}
          canCheckout={canManageStays}
          canOverrideBalance={canOverrideBalance}
          onClose={() => {
            setOpenFolio(null);
            refresh();
          }}
          onDone={refresh}
        />
        );
      })()}
    </div>
  );
}
