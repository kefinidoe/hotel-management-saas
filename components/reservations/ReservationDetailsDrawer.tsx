"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CreditCard,
  ExternalLink,
  FileDown,
  RefreshCw,
  Tag,
  User,
  X,
} from "lucide-react";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import RepriceDialog from "@/components/reservations/RepriceDialog";
import { apiErrorMessage, requestJson } from "@/lib/client-api";
import {
  downloadBookingConfirmationPdf,
  type BookingConfirmationPricingLine,
} from "@/lib/receipt-pdf";

export type CalendarReservationSummary = {
  id: string;
  code: string;
  status: string;
  checkInDate: string;
  checkOutDate: string;
  guestName: string;
  guestPhone: string | null;
  rooms: { roomId: string; roomNumber: string; rate: number }[];
};

type ReservationPriceSnapshotDetail = {
  id: string;
  version: number;
  pricingModel: string;
  currency: string;
  occupancyName: string | null;
  mealPlanName: string | null;
  mealPlanBasis: string | null;
  nightlyRate: number | string;
  nights: number;
  roomTotal: number | string;
  mealsTotal: number | string;
  extrasTotal: number | string;
  adjustmentsTotal: number | string;
  discountTotal: number | string;
  taxTotal: number | string;
  grandTotal: number | string;
  breakdown?: {
    lines?: Array<{ kind?: string; label?: string; amount?: number }>;
  } | null;
};

type ReservationFolioDetail = {
  id: string;
  isClosed: boolean;
  items: Array<{
    id: string;
    description: string;
    type: string;
    quantity: number;
    unitPrice: number | string;
    total: number | string;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    amount: number | string;
    status: string;
    reference: string | null;
    createdAt: string;
  }>;
};

type ReservationDetailPayload = {
  id: string;
  code: string;
  status: string;
  source?: string | null;
  checkInDate: string;
  checkOutDate: string;
  adults?: number | null;
  children?: number | null;
  paymentMode?: string | null;
  discount?: number | string | null;
  notes?: string | null;
  guest?: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    idNumber: string | null;
    nationality: string | null;
    vehicleRegistration: string | null;
  } | null;
  rooms?: Array<{
    id: string;
    roomId: string;
    rate: number | string;
    room?: { id: string; number: string } | null;
  }>;
  folios?: ReservationFolioDetail[];
  priceSnapshots?: ReservationPriceSnapshotDetail[];
  priceChanges?: Array<{ id: string; previousTotal: number | string; newTotal: number | string; reason: string | null; createdAt: string }>;
  stayExtensions?: Array<{
    id: string;
    nightsAdded: number;
    amountAdded: number | string;
    reason: string | null;
    approvedBy?: { id: string; name: string } | null;
  }>;
};

function toNum(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-KE", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
}

function formatStayDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function statusMeta(status: string): { label: string; tone: StatusTone } {
  switch (status) {
    case "CONFIRMED":
      return { label: "Confirmed", tone: "info" };
    case "PENDING":
      return { label: "Pending", tone: "warning" };
    case "CHECKED_IN":
      return { label: "Checked in", tone: "success" };
    case "CHECKED_OUT":
      return { label: "Checked out", tone: "neutral" };
    case "CANCELLED":
      return { label: "Cancelled", tone: "danger" };
    case "NO_SHOW":
      return { label: "No-show", tone: "danger" };
    default:
      return { label: status.replaceAll("_", " "), tone: "neutral" };
  }
}

function formatSourceLabel(source?: string | null): string | null {
  if (!source) return null;
  switch (source) {
    case "WALK_IN":
      return "Walk-in";
    case "PHONE":
      return "Phone";
    case "WEBSITE":
      return "Website";
    case "OTA":
      return "Online agency";
    case "CORPORATE":
      return "Corporate";
    default:
      return "Other";
  }
}

export default function ReservationDetailsDrawer({
  reservation,
  currency,
  hotelName,
  hotelId,
  actorId,
  canEdit,
  canReprice,
  saving,
  mutationDisabled,
  onClose,
  onCancelReservation,
  onRepriced,
}: {
  reservation: CalendarReservationSummary;
  currency: string;
  hotelName?: string;
  hotelId: string;
  actorId: string;
  canEdit: boolean;
  canReprice: boolean;
  saving: boolean;
  mutationDisabled: boolean;
  onClose: () => void;
  onCancelReservation: (id: string) => Promise<void> | void;
  onRepriced: () => void;
}) {
  const [detail, setDetail] = useState<ReservationDetailPayload | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [showReprice, setShowReprice] = useState(false);
  const [repriceNotice, setRepriceNotice] = useState<string | null>(null);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const data = await requestJson<ReservationDetailPayload>(
          `/api/reservations/${encodeURIComponent(reservation.id)}`,
          {
            headers: {
              "x-expected-hotel-id": hotelId,
              "x-expected-actor-id": actorId,
            },
            cache: "no-store",
            signal,
          }
        );
        if (!signal?.aborted) {
          setDetail(data);
        }
      } catch (err) {
        if (signal?.aborted || (err instanceof Error && err.name === "AbortError")) return;
        setDetailError(apiErrorMessage(err, "Could not load full reservation details."));
      } finally {
        if (!signal?.aborted) {
          setDetailLoading(false);
        }
      }
    },
    [reservation.id, hotelId, actorId]
  );

  useEffect(() => {
    setDetail(null);
    setConfirmingCancel(false);
    setPdfError(null);
    setRepriceNotice(null);
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving && !showReprice) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving, showReprice]);

  const effectiveStatus = detail?.status ?? reservation.status;
  const effectiveCode = detail?.code ?? reservation.code;
  const effectiveGuestName = detail?.guest?.fullName ?? reservation.guestName;
  const effectiveGuestPhone = detail?.guest?.phone ?? reservation.guestPhone;
  const effectiveCheckIn = detail?.checkInDate ?? reservation.checkInDate;
  const effectiveCheckOut = detail?.checkOutDate ?? reservation.checkOutDate;

  const nights = useMemo(() => {
    const start = new Date(effectiveCheckIn).getTime();
    const end = new Date(effectiveCheckOut).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
    return Math.max(1, Math.round((end - start) / 86400000));
  }, [effectiveCheckIn, effectiveCheckOut]);

  const rooms = useMemo(() => {
    if (detail?.rooms && detail.rooms.length > 0) {
      return detail.rooms.map((entry) => ({
        roomId: entry.roomId,
        roomNumber: entry.room?.number ?? reservation.rooms.find((r) => r.roomId === entry.roomId)?.roomNumber ?? "Room",
        rate: toNum(entry.rate),
      }));
    }
    return reservation.rooms;
  }, [detail?.rooms, reservation.rooms]);

  const snapshot = useMemo(() => {
    const list = detail?.priceSnapshots;
    if (!list || list.length === 0) return null;
    return list[list.length - 1];
  }, [detail?.priceSnapshots]);

  const financials = useMemo(() => {
    const folios = detail?.folios ?? [];
    const folioItems = folios.flatMap((folio) => folio.items ?? []);
    const completedPayments = folios.flatMap((folio) =>
      (folio.payments ?? []).filter((payment) => payment.status === "COMPLETED")
    );
    const paidAmount = completedPayments.reduce((sum, p) => sum + toNum(p.amount), 0);

    let requiredAmount = 0;
    if (folioItems.length > 0) {
      requiredAmount = folioItems.reduce((sum, item) => sum + toNum(item.total), 0);
    } else if (snapshot) {
      requiredAmount = toNum(snapshot.grandTotal);
    } else {
      const baseRooms = rooms.reduce((sum, room) => sum + room.rate * nights, 0);
      const discount = toNum(detail?.discount ?? 0);
      requiredAmount = Math.max(0, baseRooms - discount);
    }

    const balance = requiredAmount - paidAmount;

    const lines: BookingConfirmationPricingLine[] = [];
    if (folioItems.length > 0) {
      for (const item of folioItems) {
        lines.push({ label: item.description, amount: toNum(item.total) });
      }
    } else if (snapshot?.breakdown?.lines && Array.isArray(snapshot.breakdown.lines)) {
      for (const line of snapshot.breakdown.lines) {
        if (typeof line?.label === "string" && typeof line?.amount === "number" && Number.isFinite(line.amount)) {
          lines.push({ label: line.label, amount: line.amount });
        }
      }
      const disc = toNum(snapshot.discountTotal);
      if (disc > 0 && !snapshot.breakdown.lines.some((line) => line?.kind === "DISCOUNT")) {
        lines.push({ label: "Discount", amount: -disc });
      }
    } else {
      for (const room of rooms) {
        lines.push({
          label: `Room ${room.roomNumber} · ${nights} night${nights === 1 ? "" : "s"}`,
          amount: room.rate * nights,
        });
      }
      const discount = toNum(detail?.discount ?? 0);
      if (discount > 0) {
        lines.push({ label: "Discount", amount: -discount });
      }
    }

    return {
      requiredAmount,
      paidAmount,
      balance,
      lines,
      folioCount: folios.length,
      closedFolioCount: folios.filter((f) => f.isClosed).length,
      paymentCount: completedPayments.length,
    };
  }, [detail?.folios, detail?.discount, snapshot, rooms, nights]);

  const badge = statusMeta(effectiveStatus);
  const sourceLabel = formatSourceLabel(detail?.source);
  const roomNumbersLabel = rooms.map((r) => r.roomNumber).join(", ");
  const extensionNightsAdded = (detail?.stayExtensions ?? []).reduce((sum, ext) => sum + ext.nightsAdded, 0);

  async function handleDownloadPdf() {
    if (downloadingPdf) return;
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      await downloadBookingConfirmationPdf({
        hotelName,
        reservationCode: effectiveCode,
        guestName: effectiveGuestName,
        guestPhone: effectiveGuestPhone,
        guestEmail: detail?.guest?.email ?? null,
        status: effectiveStatus,
        checkInDate: effectiveCheckIn,
        checkOutDate: effectiveCheckOut,
        roomNumbers: roomNumbersLabel,
        adults: detail?.adults ?? null,
        children: detail?.children ?? null,
        currency,
        pricingLines: financials.lines,
        requiredAmount: financials.requiredAmount,
        paidAmount: financials.paidAmount,
        balance: financials.balance,
        notes: detail?.notes ?? null,
      });
    } catch (err) {
      setPdfError(apiErrorMessage(err, "Could not generate confirmation PDF."));
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-navy/45 backdrop-blur-[2px]"
      onClick={() => {
        if (!saving && !showReprice) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reservation-drawer-title"
        data-testid="reservation-details-drawer"
        className="flex h-full w-full max-w-xl flex-col border-l border-border bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs font-semibold tracking-wide text-text-secondary">
                {effectiveCode}
              </span>
              <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            </div>
            <h2 id="reservation-drawer-title" className="mt-1.5 text-xl font-bold tracking-tight text-navy truncate">
              {effectiveGuestName}
            </h2>
            <p className="mt-1 text-xs text-text-secondary tabular-nums">
              {[
                `${nights} night${nights === 1 ? "" : "s"}`,
                `Room ${roomNumbersLabel}`,
                sourceLabel,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close reservation details"
            onClick={onClose}
            disabled={saving}
            className="rounded-control p-2 text-text-secondary hover:bg-surface-secondary hover:text-text-primary transition-colors shrink-0 disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {repriceNotice && (
            <div
              role="status"
              className="rounded-control border border-success/30 bg-success/5 px-3.5 py-2.5 text-xs text-success"
            >
              {repriceNotice}
            </div>
          )}

          {detailError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-control border border-warning/40 bg-warning/5 px-3.5 py-2.5 text-xs text-warning"
            >
              <span>{detailError} Showing calendar summary.</span>
              <button
                type="button"
                onClick={() => void loadDetail()}
                className="inline-flex items-center gap-1 font-semibold underline shrink-0"
              >
                <RefreshCw size={12} />
                Retry
              </button>
            </div>
          )}

          {pdfError && (
            <div role="alert" className="rounded-control border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-xs text-danger">
              {pdfError}
            </div>
          )}

          {/* Stay & Dates */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">
              <Calendar size={14} className="text-primary-700" />
              <h3>Stay schedule</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-card border border-border bg-bg/60 p-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">Check-in</p>
                <p className="mt-1 text-sm font-semibold text-navy tabular-nums">
                  {formatStayDate(effectiveCheckIn)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">Check-out</p>
                <p className="mt-1 text-sm font-semibold text-navy tabular-nums">
                  {formatStayDate(effectiveCheckOut)}
                </p>
              </div>
              {(typeof detail?.adults === "number" || typeof detail?.children === "number") && (
                <div className="sm:col-span-2 border-t border-border pt-2.5 text-xs text-text-secondary tabular-nums">
                  Party: {detail.adults ?? 1} adult{(detail.adults ?? 1) === 1 ? "" : "s"}
                  {(detail.children ?? 0) > 0
                    ? `, ${detail.children} child${detail.children === 1 ? "" : "ren"}`
                    : ""}
                  {snapshot?.occupancyName ? ` · ${snapshot.occupancyName}` : ""}
                  {snapshot?.mealPlanName ? ` · ${snapshot.mealPlanName}` : ""}
                </div>
              )}
              {extensionNightsAdded > 0 && (
                <div className="sm:col-span-2 text-xs text-primary-700 font-medium tabular-nums">
                  Includes +{extensionNightsAdded} extended night{extensionNightsAdded === 1 ? "" : "s"}
                </div>
              )}
            </div>
          </section>

          {/* Rooms */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
              Assigned rooms
            </h3>
            <div className="divide-y divide-border rounded-card border border-border bg-surface">
              {rooms.map((room) => (
                <div key={room.roomId} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span className="font-medium text-navy">Room {room.roomNumber}</span>
                  <span className="text-text-secondary tabular-nums">
                    {money(room.rate, currency)} / night
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Guest details */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">
              <User size={14} className="text-primary-700" />
              <h3>Guest contact</h3>
            </div>
            <div className="rounded-card border border-border bg-surface p-4 text-sm space-y-2">
              <div className="flex items-center justify-between gap-4">
                <span className="text-text-secondary">Phone</span>
                <span className="font-medium text-text-primary tabular-nums">
                  {effectiveGuestPhone || "Not provided"}
                </span>
              </div>
              {detailLoading ? (
                <p className="text-xs text-text-secondary">Loading full guest and folio details…</p>
              ) : (
                <>
                  {detail?.guest?.email && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-text-secondary">Email</span>
                      <span className="font-medium text-text-primary truncate">{detail.guest.email}</span>
                    </div>
                  )}
                  {detail?.guest?.idNumber && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-text-secondary">ID / Passport</span>
                      <span className="font-medium text-text-primary tabular-nums">{detail.guest.idNumber}</span>
                    </div>
                  )}
                  {detail?.guest?.nationality && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-text-secondary">Nationality</span>
                      <span className="font-medium text-text-primary">{detail.guest.nationality}</span>
                    </div>
                  )}
                  {detail?.guest?.vehicleRegistration && (
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-text-secondary">Vehicle</span>
                      <span className="font-medium text-text-primary">{detail.guest.vehicleRegistration}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Pricing & Folio Balance */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-secondary">
                <CreditCard size={14} className="text-primary-700" />
                <h3>Pricing &amp; folio summary</h3>
              </div>
              {financials.folioCount > 0 && (
                <span className="text-xs text-text-secondary tabular-nums">
                  {financials.closedFolioCount === financials.folioCount
                    ? "Folio closed"
                    : "Folio open"}
                  {financials.paymentCount > 0 ? ` · ${financials.paymentCount} payment${financials.paymentCount === 1 ? "" : "s"}` : ""}
                </span>
              )}
            </div>
            <div className="rounded-card border border-border bg-surface p-4 space-y-2.5 text-sm">
              {snapshot && (
                <>
                  <div className="flex items-center justify-between text-text-secondary">
                    <span>Room charges</span>
                    <span className="tabular-nums">{money(toNum(snapshot.roomTotal), currency)}</span>
                  </div>
                  {toNum(snapshot.mealsTotal) > 0 && (
                    <div className="flex items-center justify-between text-text-secondary">
                      <span>Meals{snapshot.mealPlanName ? ` (${snapshot.mealPlanName})` : ""}</span>
                      <span className="tabular-nums">{money(toNum(snapshot.mealsTotal), currency)}</span>
                    </div>
                  )}
                  {toNum(snapshot.extrasTotal) > 0 && (
                    <div className="flex items-center justify-between text-text-secondary">
                      <span>Extras</span>
                      <span className="tabular-nums">{money(toNum(snapshot.extrasTotal), currency)}</span>
                    </div>
                  )}
                  {toNum(snapshot.adjustmentsTotal) !== 0 && (
                    <div className="flex items-center justify-between text-text-secondary">
                      <span>Rate adjustments</span>
                      <span className="tabular-nums">{money(toNum(snapshot.adjustmentsTotal), currency)}</span>
                    </div>
                  )}
                  {toNum(snapshot.discountTotal) > 0 && (
                    <div className="flex items-center justify-between text-success">
                      <span>Discount</span>
                      <span className="tabular-nums">-{money(toNum(snapshot.discountTotal), currency)}</span>
                    </div>
                  )}
                  {toNum(snapshot.taxTotal) > 0 && (
                    <div className="flex items-center justify-between text-text-secondary">
                      <span>Taxes</span>
                      <span className="tabular-nums">{money(toNum(snapshot.taxTotal), currency)}</span>
                    </div>
                  )}
                </>
              )}

              <div className="flex items-center justify-between border-t border-border pt-2.5 font-semibold text-navy">
                <span>Total stay charges</span>
                <span className="tabular-nums" data-testid="drawer-required-amount">
                  {money(financials.requiredAmount, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between text-text-secondary">
                <span>Paid to date</span>
                <span className="tabular-nums">{money(financials.paidAmount, currency)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-border pt-2.5 font-bold">
                <span className="text-navy">
                  {financials.balance < 0 ? "Credit balance" : "Balance due"}
                </span>
                <span
                  className={
                    financials.balance > 0
                      ? "text-danger tabular-nums"
                      : "text-success tabular-nums"
                  }
                  data-testid="drawer-balance-amount"
                >
                  {money(Math.abs(financials.balance), currency)}
                </span>
              </div>
            </div>
          </section>

          {/* Notes */}
          {detail?.notes && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
                Reservation notes
              </h3>
              <p className="rounded-card border border-border bg-bg/60 p-3.5 text-sm leading-relaxed text-text-primary whitespace-pre-line">
                {detail.notes}
              </p>
            </section>
          )}

          {/* Cancellation Confirmation */}
          {canEdit && confirmingCancel && (
            <div
              role="region"
              aria-label="Confirm reservation cancellation"
              className="rounded-card border border-danger/30 bg-danger/5 p-4 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle size={18} className="text-danger shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-text-primary">
                  <p className="font-semibold text-danger">
                    Cancel reservation {effectiveCode}?
                  </p>
                  <p className="mt-1 text-text-secondary">
                    Rooms reserved for these dates will be released immediately for other bookings.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingCancel(false)}
                  disabled={saving}
                  className="btn-secondary text-xs px-3 py-1.5"
                >
                  Keep reservation
                </button>
                <button
                  type="button"
                  onClick={() => void onCancelReservation(reservation.id)}
                  disabled={saving || mutationDisabled}
                  className="btn-danger text-xs px-3 py-1.5"
                >
                  {saving ? "Cancelling…" : "Confirm cancellation"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="border-t border-border bg-surface px-6 py-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={downloadingPdf}
              className="btn-secondary text-xs px-3 py-2"
            >
              <FileDown size={14} />
              {downloadingPdf ? "Preparing PDF…" : "Confirmation PDF"}
            </button>
            <Link
              href="/dashboard/front-desk"
              className="btn-secondary text-xs px-3 py-2"
            >
              <ExternalLink size={14} />
              Front Desk
            </Link>
            {canReprice && canEdit && detail && (
              <button
                type="button"
                onClick={() => setShowReprice(true)}
                disabled={saving || mutationDisabled}
                className="btn-secondary text-xs px-3 py-2"
              >
                <Tag size={14} />
                Reprice
              </button>
            )}
          </div>
          {canEdit && !confirmingCancel && (
            <button
              type="button"
              onClick={() => setConfirmingCancel(true)}
              disabled={saving || mutationDisabled}
              className="btn-danger text-xs px-3.5 py-2"
            >
              Cancel reservation
            </button>
          )}
        </div>
      </div>

      {showReprice && (
        <RepriceDialog
          reservation={{
            id: reservation.id,
            code: effectiveCode,
            guestName: effectiveGuestName,
            requiredAmount: financials.requiredAmount,
          }}
          currency={currency}
          onClose={() => setShowReprice(false)}
          onRepriced={(message) => {
            setRepriceNotice(message);
            void loadDetail();
            onRepriced();
          }}
        />
      )}
    </div>
  );
}
