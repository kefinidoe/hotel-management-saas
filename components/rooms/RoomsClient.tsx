"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";

import type { RoomStatus } from "@prisma/client";
import StatusBadge, { type StatusTone } from "@/components/ui/StatusBadge";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, X, Settings2 } from "lucide-react";
import { ApiRequestError, apiErrorMessage, requestJson } from "@/lib/client-api";

function outcomeUncertain(error: unknown) {
  return !(error instanceof ApiRequestError) || error.kind === "network" || error.kind === "invalid-response" || (error.status !== undefined && error.status >= 500);
}

function requireMutationResult(value: unknown, kind: "id" | "ok", expectedId?: string) {
  const data = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const valid = kind === "ok" ? data.ok === true : typeof data.id === "string" && data.id.length > 0 && (!expectedId || data.id === expectedId);
  if (!valid) throw new ApiRequestError("Invalid mutation response.", { kind: "invalid-response" });
}
import { MEAL_PLAN_LABELS, type MealPlanCode } from "@/lib/tariffs";

type Room = {
  id: string;
  number: string;
  floor: string | null;
  status: string;
  notes: string | null;
  roomTypeId: string;
  roomTypeName: string;
};

type RoomType = {
  id: string;
  name: string;
  description: string | null;
  baseRate: number;
  capacity: number;
  amenities?: string[];
  maxAdults?: number;
  maxChildren?: number;
  extraAdultFee?: number;
  /** Retained only for pre-existing meal-inclusive legacy tariffs. */
  mealPlan: string | null;
};


function statusTone(status: string): StatusTone {
  switch (status as RoomStatus) {
    case "AVAILABLE":
    case "READY":
      return "success";
    case "OCCUPIED":
      return "accent";
    case "RESERVED":
    case "CLEANING":
      return "info";
    case "DIRTY":
      return "warning";
    case "MAINTENANCE":
    case "OUT_OF_ORDER":
      return "danger";
    default:
      return "neutral";
  }
}

function toRoomRow(raw: unknown, knownTypes: RoomType[]): Room | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.number !== "string" || typeof r.roomTypeId !== "string") return null;
  const embedded = r.roomType && typeof r.roomType === "object" && !Array.isArray(r.roomType)
    ? (r.roomType as Record<string, unknown>).name
    : undefined;
  const roomTypeName = typeof embedded === "string"
    ? embedded
    : knownTypes.find((rt) => rt.id === r.roomTypeId)?.name;
  if (!roomTypeName) return null;
  return {
    id: r.id,
    number: r.number,
    floor: typeof r.floor === "string" ? r.floor : null,
    status: typeof r.status === "string" ? r.status : "AVAILABLE",
    notes: typeof r.notes === "string" ? r.notes : null,
    roomTypeId: r.roomTypeId,
    roomTypeName,
  };
}

function toRoomTypeRow(raw: unknown): RoomType | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rt = raw as Record<string, unknown>;
  if (typeof rt.id !== "string" || typeof rt.name !== "string") return null;
  const baseRate = Number(rt.baseRate);
  const capacity = Number(rt.capacity);
  if (!Number.isFinite(baseRate) || !Number.isFinite(capacity)) return null;
  return {
    id: rt.id,
    name: rt.name,
    description: typeof rt.description === "string" ? rt.description : null,
    baseRate,
    capacity,
    amenities: Array.isArray(rt.amenities) ? rt.amenities.filter((a): a is string => typeof a === "string") : undefined,
    maxAdults: typeof rt.maxAdults === "number" ? rt.maxAdults : undefined,
    maxChildren: typeof rt.maxChildren === "number" ? rt.maxChildren : undefined,
    extraAdultFee: rt.extraAdultFee !== undefined && rt.extraAdultFee !== null ? Number(rt.extraAdultFee) : undefined,
    mealPlan: typeof rt.mealPlan === "string" ? rt.mealPlan : null,
  };
}

export default function RoomsClient({
  initialRooms,
  currency = "currency unavailable",
  initialRoomTypes,
  canManage,
  useModularPricing = false,
}: {
  initialRooms: Room[];
  currency?: string;
  initialRoomTypes: RoomType[];
  canManage: boolean;
  useModularPricing?: boolean;
}) {
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[]>(initialRooms);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>(initialRoomTypes);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [addRoomOpen, setAddRoomOpen] = useState(false);
  const [manageTypesOpen, setManageTypesOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setRooms(initialRooms); }, [initialRooms]);
  useEffect(() => { setRoomTypes(initialRoomTypes); }, [initialRoomTypes]);

  async function refresh() {
    router.refresh();
  }

  function applyConfirmedRoom(raw: unknown, deletedId?: string) {
    if (deletedId) {
      setRooms((prev) => prev.filter((item) => item.id !== deletedId));
    } else {
      const saved = toRoomRow(raw, roomTypes);
      if (saved) {
        setRooms((prev) => [...prev.filter((item) => item.id !== saved.id), saved].sort((a, b) => a.number.localeCompare(b.number)));
      }
    }
    router.refresh();
  }

  function applyConfirmedRoomType(raw: unknown, deletedId?: string) {
    if (deletedId) {
      setRoomTypes((prev) => prev.filter((item) => item.id !== deletedId));
    } else {
      const saved = toRoomTypeRow(raw);
      if (saved) {
        setRoomTypes((prev) => [...prev.filter((item) => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      }
    }
    router.refresh();
  }

  return (
    <div>
      <p className="mb-3 text-xs text-text-secondary">Rates are shown using the hotel currency at page load ({currency}); rate records do not independently establish historical currency. No conversion is performed.</p>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <WorkspaceHeading section="Operations">Rooms</WorkspaceHeading>
          <p className="text-text-secondary text-sm mt-1">
            {rooms.length} {rooms.length === 1 ? "room" : "rooms"}
          </p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <button onClick={() => setManageTypesOpen(true)} className="btn-secondary">
              <Settings2 size={16} /> Room Types
            </button>
            <button onClick={() => setAddRoomOpen(true)} className="btn-primary">
              <Plus size={16} /> Add Room
            </button>
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2 mb-4">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        {rooms.map((room) => (
          <button
            key={room.id}
            onClick={() => setSelectedRoom(room)}
            className="group relative flex h-full flex-col justify-between overflow-hidden rounded-card border border-border bg-surface p-4 text-left shadow-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-popover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600/40 sm:p-5"
          >
            <div className="w-full">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="shrink-0 whitespace-nowrap">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted whitespace-nowrap">
                    Room
                  </p>
                  <p className="mt-0.5 text-2xl font-bold tracking-tight text-navy tabular-nums whitespace-nowrap">
                    {room.number}
                  </p>
                </div>

                <StatusBadge tone={statusTone(room.status)} className="shrink-0 text-[11px]">
                  {room.status.replace(/_/g, " ")}
                </StatusBadge>
              </div>

              <p className="mt-4 truncate text-sm font-medium text-text-secondary">
                {room.roomTypeName}
              </p>
            </div>

            <div className="mt-4 flex w-full items-center justify-between gap-2 border-t border-border pt-3">
              <span className="truncate text-xs text-text-muted">
                {room.floor ? `Floor ${room.floor}` : "Room details"}
              </span>
              <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-primary-700 transition-transform duration-200 group-hover:translate-x-0.5">
                View details →
              </span>
            </div>
          </button>
        ))}
        {rooms.length === 0 && (
          <div className="col-span-full rounded-2xl border border-dashed border-border bg-surface px-6 py-10 text-center">
            <p className="text-sm font-medium text-text-primary">No rooms yet</p>
            <p className="mt-1 text-sm text-text-secondary">
              Add your first room to get started.
            </p>
          </div>
        )}
      </div>

      {selectedRoom && (
        <RoomDetailModal
          room={selectedRoom}
          roomTypes={roomTypes}
          currency={currency}
          canManage={canManage}
          onClose={() => setSelectedRoom(null)}
          onSaved={applyConfirmedRoom}
          onUncertain={refresh}
          onError={setError}
        />
      )}

      {canManage && addRoomOpen && (
        <AddRoomModal
          currency={currency}
          roomTypes={roomTypes}
          onClose={() => setAddRoomOpen(false)}
          onSaved={applyConfirmedRoom}
          onUncertain={refresh}
          onError={setError}
        />
      )}

      {canManage && manageTypesOpen && (
        <RoomTypesModal
          currency={currency}
          useModularPricing={useModularPricing}
          roomTypes={roomTypes}
          onClose={() => setManageTypesOpen(false)}
          onSaved={applyConfirmedRoomType}
          onUncertain={refresh}
          onError={setError}
        />
      )}
    </div>
  );
}

function ModalShell({
  title,
  onClose,
  children,
  busy = false,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  busy?: boolean;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className={`card w-full ${wide ? "max-w-3xl" : "max-w-md"} max-h-[85vh] overflow-y-auto`}>
        <div className="flex items-center justify-between mb-4">
          <h2>{title}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={`Close ${title}`} className="text-text-secondary hover:text-text-primary disabled:opacity-50">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function inputClass() {
  return "w-full rounded-control border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent";
}

function AddRoomModal({
  currency,
  roomTypes,
  onClose,
  onSaved,
  onUncertain,
  onError: onParentError,
}: {
  roomTypes: RoomType[];
  currency: string;
  onClose: () => void;
  onSaved: (raw: unknown) => void;
  onUncertain: () => void;
  onError: (e: string | null) => void;
}) {
  const [localError, setLocalError] = useState<string | null>(null);
  function onError(message: string | null) {
    setLocalError(message);
    if (message === null) onParentError(null);
  }
  const [number, setNumber] = useState("");
  const [floor, setFloor] = useState("");
  const [roomTypeId, setRoomTypeId] = useState(roomTypes[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [uncertain, setUncertain] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || uncertain) return;
    setLoading(true);
    onError(null);
    try {
      const result = await requestJson<unknown>("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number, floor, roomTypeId }),
      });
      requireMutationResult(result, "id");
      onSaved(result);
      onClose();
    } catch (saveError) {
      if (outcomeUncertain(saveError)) {
        setUncertain(true);
        onUncertain();
        onError("The outcome is uncertain. Close this dialog and check the room list before trying again.");
      } else onError(apiErrorMessage(saveError, "Could not add room."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <ModalShell title="Add Room" onClose={onClose} busy={loading}>
      {localError && <p role="alert" className="mb-3 text-sm text-danger">{localError}</p>}
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className="block text-sm font-medium mb-1.5">Room Number</label>
          <input value={number} onChange={(e) => setNumber(e.target.value)} required className={inputClass()} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1.5">Floor (optional)</label>
          <input value={floor} onChange={(e) => setFloor(e.target.value)} className={inputClass()} />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1.5">Room Type</label>
          <select value={roomTypeId} onChange={(e) => setRoomTypeId(e.target.value)} className={inputClass()}>
            {roomTypes.map((rt) => (
              <option key={rt.id} value={rt.id}>
                {rt.name} — {currency} {rt.baseRate.toLocaleString()}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" disabled={loading || uncertain || roomTypes.length === 0} className="btn-primary w-full mt-2">
          {loading ? "Adding..." : "Add Room"}
        </button>
      </form>
    </ModalShell>
  );
}

function RoomDetailModal({
  room,
  roomTypes,
  currency,
  canManage,
  onClose,
  onSaved,
  onUncertain,
  onError: onParentError,
}: {
  room: Room;
  currency: string;
  roomTypes: RoomType[];
  canManage: boolean;
  onClose: () => void;
  onSaved: (raw: unknown, deletedId?: string) => void;
  onUncertain: () => void;
  onError: (e: string | null) => void;
}) {
  const [localError, setLocalError] = useState<string | null>(null);
  function onError(message: string | null) {
    setLocalError(message);
    if (message === null) onParentError(null);
  }
  const [number, setNumber] = useState(room.number);
  const [floor, setFloor] = useState(room.floor ?? "");
  const [notes, setNotes] = useState(room.notes ?? "");
  const [roomTypeId, setRoomTypeId] = useState(room.roomTypeId);
  const [loading, setLoading] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  function reportFailure(error: unknown, fallback: string) {
    if (outcomeUncertain(error)) {
      setUncertain(true);
      onUncertain();
      onError("The outcome is uncertain. Close this dialog and check the room status before trying again.");
    } else onError(apiErrorMessage(error, fallback));
  }

  async function save() {
    if (loading || uncertain) return;
    if (!number.trim()) { onError("Enter a room number."); return; }
    setLoading(true);
    onError(null);
    try {
      const result = await requestJson<unknown>(`/api/rooms/${room.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number: number.trim(), floor, roomTypeId, notes }),
      });
      requireMutationResult(result, "id", room.id);
      onSaved(result);
      onClose();
    } catch (saveError) {
      reportFailure(saveError, "Could not update room.");
    } finally {
      setLoading(false);
    }
  }

  async function takeOutOfOrder() {
    if (!confirm(`Take room ${room.number} out of order? Active reservations must be resolved first.`)) return;
    if (loading || uncertain) return;
    setLoading(true);
    onError(null);
    try {
      const result = await requestJson<unknown>(`/api/rooms/${room.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "OUT_OF_ORDER" }) });
      requireMutationResult(result, "id", room.id);
      onSaved(result);
      onClose();
    } catch (holdError) {
      reportFailure(holdError, "Could not take room out of order.");
    } finally {
      setLoading(false);
    }
  }

  async function remove() {
    if (
      !confirm(
        `Remove room ${room.number} from the hotel? It will disappear from active rooms and future bookings, while existing history will be kept.`
      )
    ) {
      return;
    }
    if (loading || uncertain) return;
    setLoading(true);
    onError(null);
    try {
      const result = await requestJson<unknown>(`/api/rooms/${room.id}`, { method: "DELETE" });
      requireMutationResult(result, "ok");
      onSaved(result, room.id);
      onClose();
    } catch (removeError) {
      reportFailure(removeError, "Could not remove room from the hotel.");
    } finally {
      setLoading(false);
    }
  }

  const selectedType = roomTypes.find((type) => type.id === roomTypeId);
  return (
    <ModalShell title={`Room ${room.number}`} onClose={onClose} busy={loading}>
      {localError && <p role="alert" className="mb-3 text-sm text-danger">{localError}</p>}
      <div className="space-y-3">
        <p className="text-sm text-text-secondary">Room type: {room.roomTypeName}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-sm font-medium">Room number
            <input aria-label="Room number" value={number} onChange={(e) => setNumber(e.target.value)} readOnly={!canManage} maxLength={200} className={inputClass()} />
          </label>
          <label className="text-sm font-medium">Floor
            <input aria-label="Floor" value={floor} onChange={(e) => setFloor(e.target.value)} readOnly={!canManage} maxLength={2000} className={inputClass()} />
          </label>
          <label className="text-sm font-medium">Room type
            <select aria-label="Room type" value={roomTypeId} onChange={(e) => setRoomTypeId(e.target.value)} disabled={!canManage} className={inputClass()}>
              {roomTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
            </select>
          </label>
          <div className="text-sm"><span className="font-medium">Room type base rate</span><p>{selectedType ? `${currency} ${selectedType.baseRate}` : "Unavailable"}</p></div>
          <div className="text-sm"><span className="font-medium">Room type capacity</span><p>{selectedType?.capacity ?? "Unavailable"}</p></div>
          <div className="text-sm"><span className="font-medium">Room type amenities</span><p>{selectedType?.amenities?.length ? selectedType.amenities.join(", ") : "None configured"}</p></div>
        </div>
        <p className="text-xs text-text-secondary">Rate, capacity and amenities are shared by the room type. Manage them under Room Types. Actual booking prices may vary. A room type cannot be changed while the room has an active reservation.</p>
        <div>
          <p className="block text-sm font-medium mb-1.5">Status</p>
          <p className="text-sm">{room.status.replaceAll("_", " ")}</p>
          <p className="text-xs text-text-secondary mt-1">Room status is managed through stays, housekeeping and maintenance.</p>
          {canManage && ["AVAILABLE", "READY", "DIRTY", "CLEANING"].includes(room.status) && (
            <button type="button" disabled={loading || uncertain} onClick={takeOutOfOrder} className="btn-secondary mt-2">Take out of order</button>
          )}
        </div>
        <div>
          <label htmlFor="room-notes" className="block text-sm font-medium mb-1.5">Notes</label>
          <textarea id="room-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            readOnly={!canManage}
            rows={3}
            className={inputClass()}
          />
        </div>
        {canManage ? (
          <div className="flex gap-2 pt-2">
            <button onClick={save} disabled={loading || uncertain} className="btn-primary flex-1">
              {loading ? "Saving..." : "Save Changes"}
            </button>
            <button onClick={remove} disabled={loading || uncertain} className="btn-secondary text-danger">
              Remove from hotel
            </button>
          </div>
        ) : (
          <button onClick={onClose} className="btn-secondary w-full mt-2">
            Close
          </button>
        )}
      </div>
    </ModalShell>
  );
}

function RoomTypesModal({
  currency,
  useModularPricing,
  roomTypes,
  onClose,
  onSaved,
  onUncertain,
  onError: onParentError,
}: {
  roomTypes: RoomType[];
  currency: string;
  useModularPricing: boolean;
  onClose: () => void;
  onSaved: (raw: unknown, deletedId?: string) => void;
  onUncertain: () => void;
  onError: (e: string | null) => void;
}) {
  const [localError, setLocalError] = useState<string | null>(null);
  function onError(message: string | null) {
    setLocalError(message);
    if (message === null) onParentError(null);
  }
  const [name, setName] = useState("");
  const [amenities, setAmenities] = useState("");
  const [amenitiesChanged, setAmenitiesChanged] = useState(false);
  const [baseRate, setBaseRate] = useState("");
  const [capacity, setCapacity] = useState("2");
  const [maxChildren, setMaxChildren] = useState("0");
  const [extraAdultFee, setExtraAdultFee] = useState("0");
  const [editingType, setEditingType] = useState<RoomType | null>(null);
  const [separateMeals, setSeparateMeals] = useState(false);
  const [loading, setLoading] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function startEditing(roomType: RoomType) {
    setEditingType(roomType);
    setSeparateMeals(false);
    setName(roomType.name);
    setAmenities((roomType.amenities ?? []).join(", "));
    setAmenitiesChanged(false);
    setBaseRate(String(roomType.baseRate));
    setCapacity(String(useModularPricing ? roomType.maxAdults ?? roomType.capacity : roomType.capacity));
    setMaxChildren(String(roomType.maxChildren ?? 0));
    setExtraAdultFee(String(roomType.extraAdultFee ?? 0));
    onError(null);
  }

  function cancelEditing() {
    setEditingType(null);
    setSeparateMeals(false);
    setName("");
    setAmenities("");
    setAmenitiesChanged(false);
    setBaseRate("");
    setCapacity("2");
    setMaxChildren("0");
    setExtraAdultFee("0");
    onError(null);
  }

  async function saveType(e: React.FormEvent) {
    e.preventDefault();
    if (loading || uncertain || deletingId) return;
    const numericRate = Number(baseRate);
    const numericCapacity = Number(capacity);
    if (!name.trim() || !Number.isFinite(numericRate) || numericRate < 0) {
      onError("Enter a room type name and a valid non-negative base rate.");
      return;
    }
    if (!Number.isInteger(numericCapacity) || numericCapacity < 1) {
      onError("Capacity must be a positive whole number.");
      return;
    }

    const childrenValue = Number(maxChildren);
    const fee = Number(extraAdultFee);
    if (useModularPricing && (!Number.isInteger(childrenValue) || childrenValue < 0 || childrenValue > 1000 || numericCapacity + childrenValue > 1000 || !Number.isFinite(fee) || fee < 0)) {
      onError("Enter a valid child capacity and extra adult fee (total capacity at most 1000).");
      return;
    }
    setLoading(true);
    onError(null);
    const payload = useModularPricing
      ? { name: name.trim(), baseRate: numericRate, capacity: numericCapacity + childrenValue, maxAdults: numericCapacity, maxChildren: childrenValue, extraAdultFee: fee }
      : { name: name.trim(), baseRate: numericRate, capacity: numericCapacity, ...(editingType?.mealPlan && separateMeals ? { mealPlan: null } : {}) };
    const payloadWithAmenities = amenitiesChanged ? { ...payload, amenities: amenities.split(",").map((item) => item.trim()).filter(Boolean) } : payload;
    try {
      let savedResult: unknown;
      if (editingType) {
        const result = await requestJson<unknown>(`/api/room-types/${editingType.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloadWithAmenities),
        });
        requireMutationResult(result, "id", editingType.id);
        savedResult = result;
      } else {
        const result = await requestJson<unknown>("/api/room-types", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloadWithAmenities),
        });
        requireMutationResult(result, "id");
        savedResult = result;
      }
      cancelEditing();
      onSaved(savedResult);
    } catch (saveError) {
      if (outcomeUncertain(saveError)) {
        setUncertain(true);
        onUncertain();
        onError("The outcome is uncertain. Close this dialog and check the room types before trying again.");
      } else onError(apiErrorMessage(saveError, editingType ? "Could not update room type." : "Could not add room type."));
    } finally {
      setLoading(false);
    }
  }

  async function removeType(id: string) {
    if (uncertain || loading || deletingId || !confirm("Delete this room type?")) return;
    setDeletingId(id);
    onError(null);
    try {
      const result = await requestJson<unknown>(`/api/room-types/${id}`, { method: "DELETE" });
      requireMutationResult(result, "ok");
      if (editingType?.id === id) cancelEditing();
      onSaved(result, id);
    } catch (removeError) {
      if (outcomeUncertain(removeError)) {
        setUncertain(true);
        onUncertain();
        onError("The outcome is uncertain. Close this dialog and check the room types before trying again.");
      } else onError(apiErrorMessage(removeError, "Could not delete room type."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <ModalShell title="Room Types" onClose={onClose} busy={loading || deletingId !== null} wide>
      <p className="mb-5 text-sm text-text-secondary">Create and manage room categories, their base rates and capacity. Changes apply to rooms of that type.</p>
      {localError && <p role="alert" className="mb-3 text-sm text-danger">{localError}</p>}
      <div className="space-y-2 mb-5" aria-label="Existing room types">
        {roomTypes.map((rt) => (
          <div key={rt.id} className="flex items-center justify-between gap-3 border border-border rounded-control px-4 py-3">
            <div>
              <p className="text-sm font-medium">{rt.name}</p>
              <p className="text-xs text-text-secondary">
                {currency} {rt.baseRate.toLocaleString()} · {useModularPricing ? `up to ${rt.maxAdults ?? rt.capacity} adults, ${rt.maxChildren ?? 0} children` : `sleeps ${rt.capacity}${rt.mealPlan ? ` · legacy tariff: ${MEAL_PLAN_LABELS[rt.mealPlan as MealPlanCode] ?? rt.mealPlan}` : ""}`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => startEditing(rt)}
                disabled={loading || uncertain || deletingId !== null}
                className="text-xs text-primary-700 hover:underline disabled:opacity-50"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => void removeType(rt.id)}
                disabled={loading || uncertain || deletingId !== null}
                aria-label={`Delete ${rt.name}`}
                className="text-text-secondary hover:text-danger disabled:opacity-50"
              >
                {deletingId === rt.id ? <span className="text-xs">Deleting…</span> : <X size={16} />}
              </button>
            </div>
          </div>
        ))}
        {roomTypes.length === 0 && (
          <p className="text-sm text-text-secondary">No room types yet. Add one before creating rooms or reservations.</p>
        )}
      </div>

      <form onSubmit={saveType} className="space-y-4 rounded-xl border border-border bg-bg/40 p-4 sm:p-5">
        <div>
          <h3 className="text-base font-semibold">{editingType ? `Edit ${editingType.name}` : "Add a room type"}</h3>
          <p className="mt-1 text-sm text-text-secondary">Set the details shared by rooms in this category.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">Room type name
            <input placeholder="Name (e.g. Deluxe)" value={name} onChange={(e) => setName(e.target.value)} required className={inputClass()} />
          </label>
          <label className="block text-sm font-medium">Base rate ({currency})
          <input
            placeholder={`Rate (${currency})`}
            type="number"
            min="0"
            step="0.01"
            value={baseRate}
            onChange={(e) => setBaseRate(e.target.value)}
            required
            className={inputClass()}
          />
          </label>
          <label className="block text-sm font-medium">{useModularPricing ? "Max adults" : "Capacity"}
          <input
            placeholder={useModularPricing ? "Max adults" : "Capacity"}
            aria-label={useModularPricing ? "Max adults" : "Capacity"}
            type="number"
            min="1"
            step="1"
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            required
            className={inputClass()}
          />
          </label>
        </div>
        {useModularPricing ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="text-sm">Max children<input aria-label="Max children" type="number" min="0" step="1" value={maxChildren} onChange={(e) => setMaxChildren(e.target.value)} required className={inputClass()} /></label>
            <label className="text-sm">Extra adult fee per night<input aria-label="Extra adult fee per night" type="number" min="0" step="0.01" value={extraAdultFee} onChange={(e) => setExtraAdultFee(e.target.value)} required className={inputClass()} /></label>
          </div>
        ) : null}
        <label className="block text-sm font-medium">Amenities (comma-separated, shared by rooms of this type)
          <input aria-label="Room type amenities" value={amenities} onChange={(e) => { setAmenities(e.target.value); setAmenitiesChanged(true); }} className={inputClass()} placeholder="e.g. Wi-Fi, Hot shower" />
        </label>
        {editingType?.mealPlan && !useModularPricing && (
          <div className="rounded-control border border-border p-3">
            <label className="flex items-start gap-2 text-sm font-medium">
              <input type="checkbox" checked={separateMeals} onChange={(e) => setSeparateMeals(e.target.checked)} />
              Sell this room type with meals selected separately
            </label>
            <p className="mt-1 text-xs text-text-muted">The existing rate stays unchanged; review it before saving because it may include meals. Future bookings use that rate plus any selected meal plan. Existing booking prices are not changed.</p>
          </div>
        )}
        <p className="text-xs text-text-muted">Meal plans are selected when booking. Existing meal-inclusive tariffs keep their saved plan unless you change them.</p>
        <div className="flex gap-2">
          {editingType && (
            <button type="button" onClick={cancelEditing} disabled={loading} className="btn-secondary flex-1">
              Cancel
            </button>
          )}
          <button type="submit" disabled={loading || uncertain || deletingId !== null} className="btn-primary flex-1">
            {loading ? (editingType ? "Saving..." : "Adding...") : (editingType ? "Save Changes" : "Add Room Type")}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
