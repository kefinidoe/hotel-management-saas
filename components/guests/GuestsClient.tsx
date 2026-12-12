"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";
import { useRef, useState } from "react";
import { useDurableMutation } from "@/components/recovery/DurableMutationProvider";
import { Search, X, Archive, RotateCcw, Download, Pencil, FileText } from "lucide-react";
import { downloadBookingConfirmationPdf } from "@/lib/receipt-pdf";
import { ROOM_BLOCKING_RESERVATION_STATUSES } from "@/lib/reservation-status";
import { formatDisplayDate } from "@/lib/dates";
import { ApiRequestError, apiErrorMessage, requestJson, responseErrorMessage } from "@/lib/client-api";
import FolioModal from "@/components/frontdesk/FolioModal";

type GuestRow = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  isArchived: boolean;
  currentRoom: string | null;
  lastStatus: string | null;
  checkInDate: string | null;
  checkOutDate: string | null;
};

type GuestDetail = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  idNumber: string | null;
  nationality: string | null;
  vehicleRegistration: string | null;
  notes: string | null;
  isArchived: boolean;
  reservations: {
    id: string;
    code: string;
    status: string;
    checkInDate: string;
    checkOutDate: string;
    rooms: { roomNumber: string; rate: number }[];
  }[];
  folios: { id: string; isClosed: boolean; total: number; paid: number; balance: number }[];
};

type GuestProfileDraft = {
  fullName: string;
  phone: string;
  email: string;
  idNumber: string;
  nationality: string;
  vehicleRegistration: string;
  notes: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isValidDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isGuestRow(value: unknown): value is GuestRow {
  return isObject(value) &&
    typeof value.id === "string" && Boolean(value.id.trim()) && value.id === value.id.trim() &&
    typeof value.fullName === "string" && Boolean(value.fullName.trim()) &&
    isNullableString(value.phone) && isNullableString(value.email) &&
    typeof value.isArchived === "boolean" &&
    isNullableString(value.currentRoom) && isNullableString(value.lastStatus) &&
    (value.checkInDate === null || isValidDate(value.checkInDate)) &&
    (value.checkOutDate === null || isValidDate(value.checkOutDate));
}

function isGuestList(value: unknown): value is GuestRow[] {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  return value.every((guest) => {
    if (!isGuestRow(guest) || ids.has(guest.id)) return false;
    ids.add(guest.id);
    return true;
  });
}

function isGuestDetail(value: unknown): value is GuestDetail {
  if (
    !isObject(value) ||
    typeof value.id !== "string" || !value.id.trim() || value.id !== value.id.trim() ||
    typeof value.fullName !== "string" || !value.fullName.trim() ||
    !isNullableString(value.phone) || !isNullableString(value.email) ||
    !isNullableString(value.idNumber) || !isNullableString(value.nationality) ||
    !isNullableString(value.vehicleRegistration) || !isNullableString(value.notes) ||
    typeof value.isArchived !== "boolean" ||
    !Array.isArray(value.reservations) || !Array.isArray(value.folios)
  ) return false;

  const validReservations = value.reservations.every((reservation) =>
    isObject(reservation) &&
    typeof reservation.id === "string" && Boolean(reservation.id.trim()) &&
    typeof reservation.code === "string" && Boolean(reservation.code.trim()) &&
    typeof reservation.status === "string" && Boolean(reservation.status.trim()) &&
    isValidDate(reservation.checkInDate) && isValidDate(reservation.checkOutDate) &&
    Array.isArray(reservation.rooms) && reservation.rooms.every((room) =>
      isObject(room) && typeof room.roomNumber === "string" &&
      typeof room.rate === "number" && Number.isFinite(room.rate)
    )
  );

  const validFolios = value.folios.every((folio) =>
    isObject(folio) &&
    typeof folio.id === "string" && Boolean(folio.id.trim()) &&
    typeof folio.isClosed === "boolean" &&
    typeof folio.total === "number" && Number.isFinite(folio.total) &&
    typeof folio.paid === "number" && Number.isFinite(folio.paid) &&
    typeof folio.balance === "number" && Number.isFinite(folio.balance)
  );

  return validReservations && validFolios;
}

function isArchiveResult(value: unknown, id: string, isArchived: boolean): boolean {
  return isObject(value) && value.id === id && value.isArchived === isArchived;
}

function isUpdatedGuestProfile(
  value: unknown,
  id: string
): value is Pick<
  GuestDetail,
  "id" | "fullName" | "phone" | "email" | "idNumber" | "nationality" | "vehicleRegistration" | "notes" | "isArchived"
> {
  return (
    isObject(value) &&
    value.id === id &&
    typeof value.fullName === "string" &&
    Boolean(value.fullName.trim()) &&
    isNullableString(value.phone) &&
    isNullableString(value.email) &&
    isNullableString(value.idNumber) &&
    isNullableString(value.nationality) &&
    isNullableString(value.vehicleRegistration) &&
    isNullableString(value.notes) &&
    typeof value.isArchived === "boolean"
  );
}

export default function GuestsClient({
  initialGuests,
  activeTenantId,
  activeUserId,
  hotelName,
  canSettleClosedFolios = false,
}: {
  initialGuests: GuestRow[];
  activeTenantId?: string;
  activeUserId?: string;
  hotelName?: string;
  canSettleClosedFolios?: boolean;
}) {
  const { submit } = useDurableMutation();
  const [selectedFolioId, setSelectedFolioId] = useState<string | null>(null);
  const [guests, setGuests] = useState<GuestRow[]>(() => initialGuests.filter(isGuestRow));
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<GuestDetail | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const [editing, setEditing] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [downloadingConfirmationId, setDownloadingConfirmationId] = useState<string | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<GuestProfileDraft>({
    fullName: "",
    phone: "",
    email: "",
    idNumber: "",
    nationality: "",
    vehicleRegistration: "",
    notes: "",
  });

  const archiveInFlight = useRef(false);
  const archiveNeedsReview = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailErrorStatus, setDetailErrorStatus] = useState<number | null>(null);
  const [detailRetryable, setDetailRetryable] = useState(false);
  const listRequestSequence = useRef(0);
  const detailRequestSequence = useRef(0);
  const selectedIdRef = useRef<string | null>(null);
  const queryRef = useRef("");
  const showArchivedRef = useRef(false);

  const contextHeaders = {
    ...(activeTenantId ? { "X-Expected-Hotel-Id": activeTenantId } : {}),
    ...(activeUserId ? { "X-Expected-Actor-Id": activeUserId } : {}),
  };

  async function loadGuestList(q: string, includeArchived: boolean) {
    const requestId = ++listRequestSequence.current;
    setListLoading(true);
    setError(null);
    const params = new URLSearchParams({ q });
    if (includeArchived) params.set("includeArchived", "true");
    try {
      const rows: unknown = await requestJson<unknown>(`/api/guests?${params.toString()}`, {
        headers: contextHeaders,
        cache: "no-store",
      });
      if (requestId !== listRequestSequence.current) return;
      if (!isGuestList(rows)) throw new Error("The server returned an invalid guest list.");
      setGuests(rows);
    } catch (loadError) {
      if (requestId === listRequestSequence.current) {
        setError(apiErrorMessage(loadError, "Could not load guests."));
      }
    } finally {
      if (requestId === listRequestSequence.current) setListLoading(false);
    }
  }

  function search(q: string, includeArchived = showArchivedRef.current) {
    queryRef.current = q;
    setQuery(q);
    return loadGuestList(q, includeArchived);
  }

  function toggleShowArchived() {
    const next = !showArchivedRef.current;
    showArchivedRef.current = next;
    setShowArchived(next);
    void loadGuestList(queryRef.current, next);
  }

  async function exportGuestsCsv() {
    if (exportingCsv) return;
    setExportingCsv(true);
    setError(null);
    try {
      const params = new URLSearchParams({ format: "csv" });
      if (queryRef.current) params.set("q", queryRef.current);
      if (showArchivedRef.current) params.set("includeArchived", "true");
      const res = await fetch(`/api/guests?${params.toString()}`, {
        headers: contextHeaders,
        cache: "no-store",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          (body && typeof body.error === "string" && body.error) ||
            `Could not export guest list (HTTP ${res.status}).`
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `guests-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(
        exportError instanceof Error ? exportError.message : "Could not export guest directory."
      );
    } finally {
      setExportingCsv(false);
    }
  }

  async function openGuest(id: string) {
    const canSelect = guests.some((guest) => guest.id === id);
    if (!id.trim() || id !== id.trim() || (!canSelect && selectedIdRef.current !== id)) return;
    const requestId = ++detailRequestSequence.current;
    selectedIdRef.current = id;
    setSelectedId(id);
    setDetail(null);
    setEditing(false);
    setEditError(null);
    setDocumentError(null);
    setDetailError(null);
    setDetailErrorStatus(null);
    setDetailRetryable(false);
    setDetailLoading(true);
    try {
      const guest: unknown = await requestJson<unknown>(`/api/guests/${encodeURIComponent(id)}`, {
        headers: contextHeaders,
        cache: "no-store",
      });
      if (requestId !== detailRequestSequence.current || selectedIdRef.current !== id) return;
      if (!isGuestDetail(guest) || guest.id !== id) {
        throw new Error("The server returned invalid guest details. Please try again.");
      }
      setDetail(guest);
    } catch (loadError) {
      if (requestId !== detailRequestSequence.current || selectedIdRef.current !== id) return;
      setDetail(null);
      setDetailError(apiErrorMessage(loadError, "Could not load this guest."));
      setDetailErrorStatus(loadError instanceof ApiRequestError ? loadError.status ?? null : null);
      setDetailRetryable(
        !(loadError instanceof ApiRequestError) ||
          loadError.kind === "network" ||
          (loadError.status !== undefined && loadError.status >= 500)
      );
    } finally {
      if (requestId === detailRequestSequence.current && selectedIdRef.current === id) {
        setDetailLoading(false);
      }
    }
  }

  function closeGuestDetail(refreshList = false) {
    detailRequestSequence.current += 1;
    selectedIdRef.current = null;
    setSelectedFolioId(null);
    setSelectedId(null);
    setDetail(null);
    setEditing(false);
    setSavingProfile(false);
    setEditError(null);
    setDocumentError(null);
    setDetailLoading(false);
    setDetailError(null);
    setDetailErrorStatus(null);
    setDetailRetryable(false);
    if (refreshList) void loadGuestList(queryRef.current, showArchivedRef.current);
  }

  function startEditing() {
    if (!detail) return;
    setEditError(null);
    setEditDraft({
      fullName: detail.fullName,
      phone: detail.phone ?? "",
      email: detail.email ?? "",
      idNumber: detail.idNumber ?? "",
      nationality: detail.nationality ?? "",
      vehicleRegistration: detail.vehicleRegistration ?? "",
      notes: detail.notes ?? "",
    });
    setEditing(true);
  }

  async function handleDownloadStayConfirmation(
    reservation: GuestDetail["reservations"][number]
  ) {
    if (!detail || downloadingConfirmationId === reservation.id) return;
    setDownloadingConfirmationId(reservation.id);
    setDocumentError(null);
    try {
      const start = new Date(reservation.checkInDate);
      const end = new Date(reservation.checkOutDate);
      const nights =
        Number.isFinite(start.getTime()) && Number.isFinite(end.getTime())
          ? Math.max(
              1,
              Math.round(
                (Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()) -
                  Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())) /
                  86_400_000
              )
            )
          : 1;
      const pricingLines = reservation.rooms.map((rm) => ({
        label: `Room ${rm.roomNumber} - ${nights} night${nights === 1 ? "" : "s"}`,
        amount: rm.rate * nights,
      }));
      const estimatedTotal = pricingLines.reduce((sum, item) => sum + item.amount, 0);
      await downloadBookingConfirmationPdf({
        hotelName,
        reservationCode: reservation.code,
        guestName: detail.fullName,
        guestPhone: detail.phone,
        guestEmail: detail.email,
        status: reservation.status,
        checkInDate: reservation.checkInDate,
        checkOutDate: reservation.checkOutDate,
        roomNumbers: reservation.rooms.map((rm) => rm.roomNumber).join(", "),
        pricingLines,
        requiredAmount: pricingLines.length > 0 ? estimatedTotal : null,
        notes: detail.notes,
      });
    } catch {
      setDocumentError("Could not generate the booking confirmation PDF. Please try again.");
    } finally {
      setDownloadingConfirmationId((current) =>
        current === reservation.id ? null : current
      );
    }
  }

  async function saveGuestProfile(e: React.FormEvent) {
    e.preventDefault();
    const id = selectedIdRef.current;
    const selectionRequestId = detailRequestSequence.current;
    if (!id || savingProfile || selectedIdRef.current !== id) return;

    const cleanName = editDraft.fullName.trim();
    if (cleanName.length < 2) {
      setEditError("Guest name must be at least 2 characters.");
      return;
    }

    setSavingProfile(true);
    setEditError(null);
    try {
      const response = await fetch(`/api/guests/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...contextHeaders,
        },
        body: JSON.stringify({
          fullName: cleanName,
          phone: editDraft.phone.trim() || null,
          email: editDraft.email.trim() || null,
          idNumber: editDraft.idNumber.trim() || null,
          nationality: editDraft.nationality.trim() || null,
          vehicleRegistration: editDraft.vehicleRegistration.trim() || null,
          notes: editDraft.notes.trim() || null,
        }),
      });
      const result: unknown = await response.json().catch(() => null);
      if (selectedIdRef.current !== id || detailRequestSequence.current !== selectionRequestId) {
        return;
      }
      if (!response.ok) {
        const { message } = responseErrorMessage(result, response.status);
        setEditError(message || "Could not save guest profile.");
        return;
      }
      if (!isUpdatedGuestProfile(result, id)) {
        setEditError("The server returned an unexpected guest update. Please refresh.");
        return;
      }
      setDetail((current) =>
        current && current.id === id
          ? {
              ...current,
              fullName: result.fullName,
              phone: result.phone,
              email: result.email,
              idNumber: result.idNumber,
              nationality: result.nationality,
              vehicleRegistration: result.vehicleRegistration,
              notes: result.notes,
            }
          : current
      );
      setGuests((current) =>
        current.map((row) =>
          row.id === id
            ? {
                ...row,
                fullName: result.fullName,
                phone: result.phone,
                email: result.email,
              }
            : row
        )
      );
      setEditing(false);
    } catch {
      if (selectedIdRef.current === id && detailRequestSequence.current === selectionRequestId) {
        setEditError("Could not reach the server to save guest changes.");
      }
    } finally {
      if (selectedIdRef.current === id && detailRequestSequence.current === selectionRequestId) {
        setSavingProfile(false);
      }
    }
  }

  async function setArchived(isArchived: boolean) {
    const id = selectedIdRef.current;
    const selectedDetail = detail;
    const selectionRequestId = detailRequestSequence.current;
    if (
      archiveInFlight.current ||
      archiveNeedsReview.current ||
      !id ||
      !isGuestDetail(selectedDetail) ||
      selectedDetail.id !== id ||
      id !== selectedIdRef.current
    )
      return;
    if (
      isArchived &&
      !confirm(
        "Archive this guest? They'll be hidden from the list, but all their stay and payment history stays intact and can be restored anytime."
      )
    ) {
      return;
    }
    if (selectedIdRef.current !== id || detailRequestSequence.current !== selectionRequestId) return;
    archiveInFlight.current = true;
    setArchiving(true);
    setDetailError(null);
    setDetailErrorStatus(null);
    setDetailRetryable(false);
    try {
      const response = await submit("GUEST_ARCHIVE", `/api/guests/${encodeURIComponent(id)}`, "PATCH", {
        isArchived,
        expectedIsArchived: selectedDetail.isArchived,
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const { message, code } = responseErrorMessage(result, response.status);
        throw new ApiRequestError(message, {
          kind:
            response.status === 401
              ? "unauthorized"
              : response.status === 403
                ? "forbidden"
                : "http",
          status: response.status,
          code,
        });
      }
      if (!isArchiveResult(result, id, isArchived)) {
        throw new Error("The server returned an invalid guest update. Please refresh and try again.");
      }
      if (selectedIdRef.current === id && detailRequestSequence.current === selectionRequestId) {
        setDetail((current) => (current?.id === id ? { ...current, isArchived } : current));
      }
      await loadGuestList(queryRef.current, showArchivedRef.current);
    } catch (mutationError) {
      const uncertain =
        !(mutationError instanceof ApiRequestError) ||
        mutationError.kind === "network" ||
        mutationError.kind === "invalid-response" ||
        mutationError.status === 404 ||
        mutationError.status === 409 ||
        (mutationError.status !== undefined && mutationError.status >= 500);
      if (uncertain) {
        archiveNeedsReview.current = true;
        setNeedsReview(true);
      }
      if (selectedIdRef.current === id && detailRequestSequence.current === selectionRequestId) {
        setDetailError(
          uncertain
            ? "The update was not confirmed or guest details changed. Refresh and independently verify before making another guest update."
            : apiErrorMessage(mutationError, "Could not update this guest.")
        );
        setDetailErrorStatus(
          mutationError instanceof ApiRequestError ? mutationError.status ?? null : null
        );
        setDetailRetryable(
          !(mutationError instanceof ApiRequestError) ||
            mutationError.kind === "network" ||
            (mutationError.status !== undefined && mutationError.status >= 500)
        );
      }
    } finally {
      archiveInFlight.current = false;
      setArchiving(false);
    }
  }

  return (
    <div>
      <WorkspaceHeading section="Operations">Guests</WorkspaceHeading>
      <p className="mt-1 mb-4 text-sm text-text-secondary">
        Search by name, phone, or email.
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="relative min-w-[220px] max-w-md flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Search guests..."
            className="w-full rounded-control border border-border bg-surface py-2.5 pl-9 pr-3 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>
        <label className="flex items-center gap-2 whitespace-nowrap text-sm text-text-secondary">
          <input type="checkbox" checked={showArchived} onChange={toggleShowArchived} />
          Show archived
        </label>
        <button
          type="button"
          onClick={() => void exportGuestsCsv()}
          disabled={listLoading || exportingCsv}
          className="btn-secondary ml-auto flex items-center gap-2 whitespace-nowrap text-sm"
        >
          <Download size={15} />
          {exportingCsv ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-3 rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadGuestList(queryRef.current, showArchivedRef.current)}
            disabled={listLoading}
            className="underline disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      )}
      {needsReview && (
        <div
          role="alert"
          className="mb-3 rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
        >
          A guest update could not be confirmed or used stale details. Refresh and independently verify
          its outcome before another update.{" "}
          <a href="/dashboard/guests" className="underline">
            Refresh guest page
          </a>
        </div>
      )}

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase text-text-muted">
              <th className="p-3 font-medium">Guest</th>
              <th className="p-3 font-medium">Phone</th>
              <th className="p-3 font-medium">Room</th>
              <th className="p-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {!listLoading &&
              !error &&
              guests.map((g) => (
                <tr
                  key={g.id}
                  onClick={() => openGuest(g.id)}
                  className="cursor-pointer border-b border-border last:border-0 hover:bg-primary-50/40"
                >
                  <td className="p-3 font-medium">
                    {g.fullName}
                    {g.isArchived && (
                      <span className="ml-2 rounded border border-border px-1.5 py-0.5 text-xs text-text-muted">
                        Archived
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-text-secondary">{g.phone ?? "—"}</td>
                  <td className="p-3 text-text-secondary">{g.currentRoom ?? "—"}</td>
                  <td className="p-3 text-text-secondary">
                    {g.lastStatus?.replace("_", " ") ?? "—"}
                  </td>
                </tr>
              ))}
            {listLoading && (
              <tr>
                <td colSpan={4} role="status" className="p-6 text-center text-text-secondary">
                  Loading guests…
                </td>
              </tr>
            )}
            {!listLoading && !error && guests.length === 0 && (
              <tr>
                <td colSpan={4} className="p-6 text-center text-text-secondary">
                  No guests found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selectedId && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/45 p-4 backdrop-blur-[2px]">
          <div role="dialog" aria-modal="true" className="card max-h-[85vh] w-full max-w-lg overflow-y-auto">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2>{detail?.fullName ?? (detailLoading ? "Loading..." : "Guest details")}</h2>
              <div className="flex items-center gap-2">
                {detail && !detailLoading && !detailError && !editing && (
                  <button
                    type="button"
                    onClick={startEditing}
                    className="btn-secondary flex items-center gap-1.5 px-2.5 py-1 text-xs whitespace-nowrap"
                  >
                    <Pencil size={13} /> Edit profile
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close guest details"
                  onClick={() => closeGuestDetail()}
                  className="text-text-secondary hover:text-text-primary"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {detailLoading && (
              <p role="status" className="text-sm text-text-secondary">
                Loading guest details…
              </p>
            )}

            {detailError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
              >
                <span>{detailError}</span>
                <div className="flex shrink-0 items-center gap-3">
                  {detailErrorStatus === 401 && (
                    <a href="/login" className="underline">
                      Sign in
                    </a>
                  )}
                  {detailRetryable && (
                    <button
                      type="button"
                      onClick={() => void openGuest(selectedId)}
                      disabled={detailLoading}
                      className="underline disabled:opacity-50"
                    >
                      Retry
                    </button>
                  )}
                  <button type="button" onClick={() => closeGuestDetail(true)} className="underline">
                    Back to guest list
                  </button>
                </div>
              </div>
            )}

            {detail && (
              <div className="space-y-6">
                {editing ? (
                  <form onSubmit={saveGuestProfile} className="space-y-3 rounded-control border border-border bg-bg/50 p-4">
                    <div>
                      <label htmlFor="guest-edit-name" className="mb-1 block text-xs font-medium text-text-secondary">
                        Full Name
                      </label>
                      <input
                        id="guest-edit-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={120}
                        value={editDraft.fullName}
                        onChange={(e) => setEditDraft((prev) => ({ ...prev, fullName: e.target.value }))}
                        className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="guest-edit-phone" className="mb-1 block text-xs font-medium text-text-secondary">
                          Phone
                        </label>
                        <input
                          id="guest-edit-phone"
                          type="tel"
                          maxLength={100}
                          value={editDraft.phone}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, phone: e.target.value }))}
                          className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="guest-edit-email" className="mb-1 block text-xs font-medium text-text-secondary">
                          Email
                        </label>
                        <input
                          id="guest-edit-email"
                          type="email"
                          maxLength={150}
                          value={editDraft.email}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, email: e.target.value }))}
                          className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="guest-edit-id" className="mb-1 block text-xs font-medium text-text-secondary">
                          National ID / Passport
                        </label>
                        <input
                          id="guest-edit-id"
                          type="text"
                          maxLength={80}
                          value={editDraft.idNumber}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, idNumber: e.target.value }))}
                          className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label htmlFor="guest-edit-nationality" className="mb-1 block text-xs font-medium text-text-secondary">
                          Nationality
                        </label>
                        <input
                          id="guest-edit-nationality"
                          type="text"
                          maxLength={80}
                          value={editDraft.nationality}
                          onChange={(e) => setEditDraft((prev) => ({ ...prev, nationality: e.target.value }))}
                          className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="guest-edit-vehicle" className="mb-1 block text-xs font-medium text-text-secondary">
                        Vehicle Registration
                      </label>
                      <input
                        id="guest-edit-vehicle"
                        type="text"
                        maxLength={40}
                        value={editDraft.vehicleRegistration}
                        onChange={(e) =>
                          setEditDraft((prev) => ({ ...prev, vehicleRegistration: e.target.value }))
                        }
                        className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="guest-edit-notes" className="mb-1 block text-xs font-medium text-text-secondary">
                        Notes &amp; Preferences
                      </label>
                      <textarea
                        id="guest-edit-notes"
                        rows={2}
                        maxLength={1000}
                        value={editDraft.notes}
                        onChange={(e) => setEditDraft((prev) => ({ ...prev, notes: e.target.value }))}
                        className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm"
                        placeholder="Allergies, VIP preferences, late arrival notes…"
                      />
                    </div>
                    {editError && (
                      <p role="alert" className="rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-xs text-danger">
                        {editError}
                      </p>
                    )}
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingProfile}
                        onClick={() => {
                          setEditing(false);
                          setEditError(null);
                        }}
                        className="btn-secondary text-xs whitespace-nowrap"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="btn-primary text-xs whitespace-nowrap"
                      >
                        {savingProfile ? "Saving..." : "Save changes"}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-1 text-sm text-text-secondary">
                    <p>Phone: {detail.phone ?? "—"}</p>
                    <p>Email: {detail.email ?? "—"}</p>
                    <p>National ID: {detail.idNumber ?? "—"}</p>
                    <p>Nationality: {detail.nationality ?? "—"}</p>
                    <p>Vehicle Reg: {detail.vehicleRegistration ?? "—"}</p>
                    <p>Notes: {detail.notes ?? "—"}</p>
                  </div>
                )}

                <div>
                  <h3 className="mb-2">Stay History</h3>
                  {documentError && (
                    <p
                      role="alert"
                      className="mb-2 rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-xs text-danger"
                    >
                      {documentError}
                    </p>
                  )}
                  <div className="space-y-2">
                    {detail.reservations.map((r) => (
                      <div key={r.id} className="rounded-control border border-border px-3 py-2 text-sm">
                        <div className="flex justify-between gap-2">
                          <span className="font-medium">
                            {r.rooms.map((rr) => rr.roomNumber).join(", ")} — {r.code}
                          </span>
                          <span className="text-text-secondary">{r.status.replace("_", " ")}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs text-text-secondary">
                            {formatDisplayDate(r.checkInDate)} – {formatDisplayDate(r.checkOutDate)}
                          </p>
                          <button
                            type="button"
                            disabled={downloadingConfirmationId !== null}
                            onClick={() => void handleDownloadStayConfirmation(r)}
                            aria-label={`Confirmation PDF for ${r.code}`}
                            className="inline-flex items-center gap-1 text-xs font-medium text-primary-700 hover:underline disabled:opacity-50 whitespace-nowrap"
                          >
                            <FileText size={12} aria-hidden="true" />
                            {downloadingConfirmationId === r.id ? "Preparing..." : "Confirmation PDF"}
                          </button>
                        </div>
                      </div>
                    ))}
                    {detail.reservations.length === 0 && (
                      <p className="text-sm text-text-secondary">No reservations yet.</p>
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2">Financial History</h3>
                  {detail.folios.length > 0 && (
                    <p className="mb-2 text-xs text-text-secondary">
                      Historical currency is not reliably recorded. Amounts may combine currencies
                      and must be verified before reconciliation.
                    </p>
                  )}
                  <div className="space-y-2">
                    {detail.folios.map((f) => (
                      <div
                        key={f.id}
                        className="flex justify-between rounded-control border border-border px-3 py-2 text-sm"
                      >
                        <span className="text-text-secondary">
                          {f.isClosed ? "Closed folio" : "Open folio"}
                        </span>
                        <span
                          className={
                            f.balance > 0 ? "font-medium text-danger" : "font-medium text-success"
                          }
                        >
                          {f.balance < 0 ? "Credit" : "Balance due"}:{" "}
                          {Math.abs(f.balance).toLocaleString()}
                        </span>
                        {activeTenantId && (
                          <button
                            type="button"
                            className="underline"
                            onClick={() => setSelectedFolioId(f.id)}
                            aria-label={`View folio ${f.id}`}
                          >
                            View folio
                          </button>
                        )}
                      </div>
                    ))}
                    {detail.folios.length === 0 && (
                      <p className="text-sm text-text-secondary">No billing history yet.</p>
                    )}
                  </div>
                </div>

                <div className="border-t border-border pt-2">
                  {detail.isArchived ? (
                    <button
                      onClick={() => void setArchived(false)}
                      disabled={archiving || needsReview || Boolean(detailError)}
                      className="flex items-center gap-2 text-sm text-primary-700 hover:text-primary-700 disabled:opacity-50"
                    >
                      <RotateCcw size={16} /> Restore guest
                    </button>
                  ) : (
                    <>
                      {detail.reservations.some((r) =>
                        (ROOM_BLOCKING_RESERVATION_STATUSES as readonly string[]).includes(r.status)
                      ) && (
                        <p className="mb-2 text-xs text-text-secondary">
                          Guests with pending, confirmed, or checked-in reservations cannot be
                          archived.
                        </p>
                      )}
                      <button
                        onClick={() => void setArchived(true)}
                        disabled={
                          archiving ||
                          needsReview ||
                          Boolean(detailError) ||
                          detail.reservations.some((r) =>
                            (ROOM_BLOCKING_RESERVATION_STATUSES as readonly string[]).includes(
                              r.status
                            )
                          )
                        }
                        className="flex items-center gap-2 text-sm text-danger hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-40"
                        title={
                          detail.reservations.some((r) =>
                            (ROOM_BLOCKING_RESERVATION_STATUSES as readonly string[]).includes(
                              r.status
                            )
                          )
                            ? "Can't archive a guest with a pending, confirmed, or checked-in reservation"
                            : undefined
                        }
                      >
                        <Archive size={16} /> Archive guest
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {selectedFolioId && activeTenantId && activeUserId && selectedId && (
        <FolioModal
          key={`${activeTenantId}:${activeUserId}:${selectedFolioId}`}
          hotelName={hotelName}
          activeTenantId={activeTenantId}
          activeUserId={activeUserId}
          folioId={selectedFolioId}
          reservationId=""
          canCheckout={false}
          canOverrideBalance={canSettleClosedFolios}
          onClose={() => {
            setSelectedFolioId(null);
            void openGuest(selectedId);
          }}
          onDone={() => {
            void openGuest(selectedId);
          }}
        />
      )}
    </div>
  );
}
