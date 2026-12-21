"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiRequestError, apiErrorMessage, requestJson } from "@/lib/client-api";
import { Plus, X } from "lucide-react";

type Ticket = {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  cost: number | null;
  roomId: string | null;
  roomLinkInvalid?: boolean;
  roomNumber: string | null;
  assigneeId: string | null;
  assigneeUnavailable?: boolean;
  assigneeName: string | null;
  updatedAt: string;
};
type Room = { id: string; number: string };
type Staff = { id: string; name: string; role: string };

const COLUMNS = [
  { key: "OPEN", label: "Open" },
  { key: "IN_PROGRESS", label: "In Progress" },
  { key: "WAITING_PARTS", label: "Waiting Parts" },
  { key: "COMPLETED", label: "Completed" },
];

function inputClass() {
  return "w-full rounded-control border border-border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent";
}

export default function MaintenanceClient({
  initialTickets,
  rooms,
  staff,
  activeTenantId,
  activeUserId,
}: {
  initialTickets: Ticket[];
  activeTenantId: string;
  activeUserId: string;
  rooms: Room[];
  staff: Staff[];
}) {
  const router = useRouter();
  const [tickets, setTickets] = useState<Ticket[]>(initialTickets);
  const [error, setError] = useState<string | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [selected, setSelected] = useState<Ticket | null>(null);

  useEffect(() => { setTickets(initialTickets); }, [initialTickets]);

  function applyConfirmedTicket(raw?: unknown) {
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const t = raw as Record<string, unknown>;
      if (typeof t.id === "string" && typeof t.title === "string" && typeof t.status === "string") {
        const roomId = typeof t.roomId === "string" ? t.roomId : null;
        const confirmed: Ticket = {
          id: t.id,
          title: t.title,
          description: typeof t.description === "string" ? t.description : null,
          priority: typeof t.priority === "string" ? t.priority : "normal",
          status: t.status,
          cost: t.cost !== undefined && t.cost !== null ? Number(t.cost) : null,
          roomId,
          roomLinkInvalid: t.roomLinkInvalid === true,
          roomNumber: typeof t.roomNumber === "string"
            ? t.roomNumber
            : roomId ? rooms.find((r) => r.id === roomId)?.number ?? null : null,
          assigneeId: typeof t.assigneeId === "string" ? t.assigneeId : null,
          assigneeUnavailable: t.assigneeUnavailable === true,
          assigneeName: typeof t.assigneeName === "string"
            ? t.assigneeName
            : typeof t.assigneeId === "string" ? staff.find((s) => s.id === t.assigneeId)?.name ?? null : null,
          updatedAt: typeof t.updatedAt === "string" ? t.updatedAt : new Date().toISOString(),
        };
        setTickets((prev) => [confirmed, ...prev.filter((item) => item.id !== confirmed.id)]);
      }
    }
    router.refresh();
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <WorkspaceHeading section="Operations">Maintenance</WorkspaceHeading>
          <p className="text-text-secondary text-sm mt-1">Track repair and upkeep tickets by room.</p>
        </div>
        <button onClick={() => setNewOpen(true)} className="btn-primary">
          <Plus size={16} /> New Ticket
        </button>
      </div>

      {error && (
        <p className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2 mb-4">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {COLUMNS.map((col) => {
          const items = tickets.filter((t) => t.status === col.key);
          return (
            <div key={col.key} className="rounded-2xl border border-border bg-white/50 p-3 sm:p-4">
              <h2 className="mb-4 flex items-center justify-between gap-2 border-b border-border pb-3 text-sm"><span>{col.label}</span><span className="rounded-full bg-white px-2.5 py-1 text-xs text-text-secondary shadow-sm">{items.length}</span></h2>
              <div className="space-y-3">
                {items.map((t) => (
                  <button key={t.id} onClick={() => setSelected(t)} disabled={t.roomLinkInvalid} className="card text-left w-full hover:border-primary-300 disabled:opacity-70">
                    <p className="font-medium">{t.roomLinkInvalid ? "Room link unavailable" : t.roomNumber ? `Room ${t.roomNumber}` : "General"}</p>
                    <p className="text-sm text-text-secondary">{t.title}</p>
                    {t.roomLinkInvalid && <p className="text-xs text-danger">Room link cannot be verified. Contact a manager before updating this ticket.</p>}
                    <span className="badge bg-danger/10 text-danger capitalize mt-2">{t.priority}</span>
                  </button>
                ))}
                {items.length === 0 && <p className="rounded-xl border border-dashed border-border bg-white/70 px-4 py-6 text-center text-xs text-text-secondary">Nothing here.</p>}
              </div>
            </div>
          );
        })}
      </div>

      {newOpen && (
        <NewTicketModal
          rooms={rooms}
          activeTenantId={activeTenantId}
          activeUserId={activeUserId}
          onClose={() => setNewOpen(false)}
          onCreated={applyConfirmedTicket}
          onError={setError}
        />
      )}

      {selected && (
        <TicketDetailModal
          ticket={selected}
          staff={staff}
          activeTenantId={activeTenantId}
          activeUserId={activeUserId}
          onClose={() => setSelected(null)}
          onSaved={applyConfirmedTicket}
          onError={setError}
        />
      )}
    </div>
  );
}

type MaintenanceAttempt = { hotelId: string; userId: string; key: string; payload: { title: string; description: string; roomId: string | null; priority: string; takeOutOfService: boolean } };
const maintenanceRecoveryKey = "hotel-flow:maintenance-create:v1";
function readMaintenanceAttempt(): MaintenanceAttempt | null | "blocked" {
  try {
    const raw = sessionStorage.getItem(maintenanceRecoveryKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return "blocked";
    const candidate = value as Record<string, unknown>, p = candidate.payload;
    if (typeof candidate.hotelId !== "string" || !candidate.hotelId || typeof candidate.userId !== "string" || !candidate.userId || typeof candidate.key !== "string" || candidate.key.length < 4 || candidate.key.length > 128 || !p || typeof p !== "object" || Array.isArray(p)) return "blocked";
    const payload = p as Record<string, unknown>;
    if (typeof payload.title !== "string" || !payload.title.trim() || payload.title.length > 200 || typeof payload.description !== "string" || payload.description.length > 2000 || !(payload.roomId === null || typeof payload.roomId === "string") || !["low", "normal", "high"].includes(String(payload.priority)) || typeof payload.takeOutOfService !== "boolean") return "blocked";
    return candidate as MaintenanceAttempt;
  } catch { return "blocked"; }
}

function NewTicketModal({
  rooms,
  activeTenantId,
  activeUserId,
  onClose,
  onCreated,
  onError,
}: {
  rooms: Room[];
  activeTenantId: string;
  activeUserId: string;
  onClose: () => void;
  onCreated: (raw?: unknown) => void;
  onError: (e: string | null) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [roomId, setRoomId] = useState("");
  const [priority, setPriority] = useState("normal");
  const [takeOutOfService, setTakeOutOfService] = useState(false);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<MaintenanceAttempt | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    const stored = readMaintenanceAttempt();
    setBlocked(stored === "blocked"); setAttempt(stored === "blocked" ? null : stored); setReady(true);
  }, [activeTenantId, activeUserId]);
  const mismatch = !!attempt && (attempt.hotelId !== activeTenantId || attempt.userId !== activeUserId);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy.current || blocked || mismatch) return;
    const existing = attempt;
    let current = existing;
    if (!current) {
      if (!globalThis.crypto?.randomUUID) { setLocalError("A secure request identifier is unavailable. No ticket was submitted."); return; }
      current = { hotelId: activeTenantId, userId: activeUserId, key: crypto.randomUUID(), payload: { title, description, roomId: roomId || null, priority, takeOutOfService } };
      try { sessionStorage.setItem(maintenanceRecoveryKey, JSON.stringify(current)); if (sessionStorage.getItem(maintenanceRecoveryKey) !== JSON.stringify(current)) throw new Error(); setAttempt(current); }
      catch { setLocalError("The recovery record could not be saved. No ticket was submitted."); return; }
    }
    busy.current = true; setLoading(true); setLocalError(null); onError(null);
    try {
      const ticket = await requestJson<unknown>("/api/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": current.key, "X-Expected-Hotel-Id": current.hotelId, "X-Expected-Actor-Id": current.userId },
        body: JSON.stringify(current.payload),
      });
      if (!ticket || typeof ticket !== "object" || typeof (ticket as { id?: unknown }).id !== "string") throw new Error("Invalid ticket response.");
      try { sessionStorage.removeItem(maintenanceRecoveryKey); if (sessionStorage.getItem(maintenanceRecoveryKey) !== null) throw new Error(); setAttempt(null); }
      catch { setLocalError("The ticket was recorded, but its recovery record could not be cleared. Retry the same request; do not create another."); onCreated(); return; }
      onCreated(ticket); onClose();
    } catch (error) {
      const rejected = !existing && error instanceof ApiRequestError && [400, 401, 403, 404, 422].includes(error.status ?? 0);
      if (rejected) {
        try { sessionStorage.removeItem(maintenanceRecoveryKey); if (sessionStorage.getItem(maintenanceRecoveryKey) !== null) throw new Error(); setAttempt(null); setLocalError(apiErrorMessage(error, "Could not create ticket.")); }
        catch { setLocalError("The request was rejected but the recovery record could not be cleared. Verify it before trying again."); }
      } else { setLocalError("The ticket outcome is uncertain. Retry the same request; do not create another ticket."); onCreated(); }
    } finally { busy.current = false; setLoading(false); }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4">
      <div role="dialog" aria-modal="true" className="card w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2>New Maintenance Ticket</h2>
          <button type="button" aria-label="Close maintenance dialog" onClick={onClose} className="text-text-secondary hover:text-text-primary">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          {blocked && <p role="alert" className="text-sm text-danger">The saved maintenance recovery record is invalid or unavailable. Verify the ticket list before attempting another.</p>}
          {mismatch && <p role="alert" className="text-sm text-danger">This saved request belongs to another hotel or user. Switch back to its original context to recover it.</p>}
          {attempt && !mismatch && <p role="status" className="text-sm text-text-secondary">A saved request must be verified using its original details before creating another.</p>}
          <fieldset disabled={!!attempt || blocked || !ready} className="space-y-3 disabled:opacity-60">
          <div>
            <label className="block text-sm font-medium mb-1.5">Title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Shower leaking" className={inputClass()} />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">Room (optional)</label>
            <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className={inputClass()}>
              <option value="">General / not room-specific</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  Room {r.number}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">Priority</label>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className={inputClass()}>
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">Notes</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputClass()} />
          </div>
          {roomId && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={takeOutOfService} onChange={(e) => setTakeOutOfService(e.target.checked)} />
              Require vacancy; for an out-of-order room, management can start repair
            </label>
          )}
          {roomId && <p className="text-xs text-text-secondary">Vacant rooms are held for maintenance until the ticket is resolved. Occupied rooms stay occupied; check-in is blocked while a repair is open.</p>}
          </fieldset>
          {localError && <p role="alert" className="text-sm text-danger">{localError}</p>}
          <button type="submit" disabled={loading || blocked || mismatch || !ready} className="btn-primary w-full mt-2">
            {loading ? "Creating..." : attempt ? "Retry same ticket" : "Create Ticket"}
          </button>
        </form>
      </div>
    </div>
  );
}

type UpdateAttempt = { hotelId: string; userId: string; ticketId: string; key: string; updatedAt: string; payload: { status: string; assigneeId?: string | null; cost: number | null; description: string } };
const updateRecoveryKey = "hotel-flow:maintenance-update:v1";
function readUpdateAttempt(): UpdateAttempt | null | "blocked" {
  try {
    const raw = sessionStorage.getItem(updateRecoveryKey);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return "blocked";
    const item = value as Record<string, unknown>, p = item.payload;
    if (typeof item.hotelId !== "string" || !item.hotelId || typeof item.userId !== "string" || !item.userId || typeof item.ticketId !== "string" || !item.ticketId || typeof item.key !== "string" || item.key.length < 4 || item.key.length > 128 || typeof item.updatedAt !== "string" || !Number.isFinite(Date.parse(item.updatedAt)) || new Date(item.updatedAt).toISOString() !== item.updatedAt || !p || typeof p !== "object" || Array.isArray(p)) return "blocked";
    const payload = p as Record<string, unknown>;
    if (!COLUMNS.some(column => column.key === payload.status) || !(payload.assigneeId === undefined || payload.assigneeId === null || typeof payload.assigneeId === "string" && payload.assigneeId.length <= 200) || !(payload.cost === null || typeof payload.cost === "number" && Number.isFinite(payload.cost) && payload.cost >= 0 && payload.cost <= 99999999.99) || typeof payload.description !== "string" || payload.description.length > 2000) return "blocked";
    return item as UpdateAttempt;
  } catch { return "blocked"; }
}

function TicketDetailModal({
  ticket,
  staff,
  activeTenantId,
  activeUserId,
  onClose,
  onSaved,
  onError,
}: {
  ticket: Ticket;
  staff: Staff[];
  activeTenantId: string;
  activeUserId: string;
  onClose: () => void;
  onSaved: (raw?: unknown) => void;
  onError: (e: string | null) => void;
}) {
  const [status, setStatus] = useState(ticket.status);
  const [assigneeChoice, setAssigneeChoice] = useState(ticket.assigneeUnavailable ? "unavailable" : ticket.assigneeId ? `user:${ticket.assigneeId}` : "none");
  const [cost, setCost] = useState(ticket.cost?.toString() ?? "");
  const [description, setDescription] = useState(ticket.description ?? "");
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<UpdateAttempt | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    const stored = readUpdateAttempt();
    setBlocked(stored === "blocked"); setAttempt(stored === "blocked" ? null : stored); setReady(true);
  }, [activeTenantId, activeUserId, ticket.id]);
  const mismatch = !!attempt && (attempt.hotelId !== activeTenantId || attempt.userId !== activeUserId || attempt.ticketId !== ticket.id);

  async function save() {
    if (busy.current || !ready || blocked || mismatch) return;
    const existing = attempt;
    let current = existing;
    if (!current) {
      if (!globalThis.crypto?.randomUUID || !ticket.updatedAt) { setLocalError("The ticket version or secure request identifier is unavailable. Refresh before updating."); return; }
      const assignment = assigneeChoice === "unavailable" ? {} : { assigneeId: assigneeChoice === "none" ? null : assigneeChoice.slice(5) };
      current = { hotelId: activeTenantId, userId: activeUserId, ticketId: ticket.id, key: crypto.randomUUID(), updatedAt: ticket.updatedAt, payload: { status, ...assignment, cost: cost ? Number(cost) : null, description } };
      if (current.payload.cost !== null && !Number.isFinite(current.payload.cost)) { setLocalError("Enter a valid cost."); return; }
      try { sessionStorage.setItem(updateRecoveryKey, JSON.stringify(current)); if (sessionStorage.getItem(updateRecoveryKey) !== JSON.stringify(current)) throw new Error(); setAttempt(current); }
      catch { setLocalError("The recovery record could not be saved. No update was submitted."); return; }
    }
    busy.current = true; setLoading(true); setLocalError(null); onError(null);
    try {
      const result = await requestJson<unknown>(`/api/maintenance/${encodeURIComponent(current.ticketId)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Idempotency-Key": current.key, "X-Expected-Hotel-Id": current.hotelId, "X-Expected-Actor-Id": current.userId, "X-Expected-Ticket-Updated-At": current.updatedAt },
        body: JSON.stringify(current.payload),
      });
      if (!result || typeof result !== "object" || (result as { id?: unknown }).id !== current.ticketId) throw new Error("Invalid ticket response.");
      try { sessionStorage.removeItem(updateRecoveryKey); if (sessionStorage.getItem(updateRecoveryKey) !== null) throw new Error(); setAttempt(null); }
      catch { setLocalError("The update was confirmed but its recovery record could not be cleared. Retry the same update."); onSaved(); return; }
      onSaved(result); onClose();
    } catch (error) {
      const rejected = !existing && error instanceof ApiRequestError && [400, 401, 403, 404, 422].includes(error.status ?? 0);
      if (rejected) {
        try { sessionStorage.removeItem(updateRecoveryKey); if (sessionStorage.getItem(updateRecoveryKey) !== null) throw new Error(); setAttempt(null); setLocalError(apiErrorMessage(error, "Could not update ticket.")); }
        catch { setLocalError("The request was rejected but its recovery record could not be cleared. Verify it before trying again."); }
      } else {
        setLocalError("The update may have been saved or the ticket changed. Retry the same update; if it cannot be confirmed, ask a manager to verify it before clearing the recovery record.");
        onSaved();
      }
    } finally { busy.current = false; setLoading(false); }
  }

  function clearVerifiedAttempt() {
    if (loading || !attempt || mismatch) return;
    if (!confirm("Only clear this recovery record after a manager has verified the ticket and audit history. Clearing it does not undo an update. Have you verified the outcome?")) return;
    try { sessionStorage.removeItem(updateRecoveryKey); if (sessionStorage.getItem(updateRecoveryKey) !== null) throw new Error(); setAttempt(null); setLocalError("Recovery record cleared after verification. Close and refresh the ticket before editing."); setBlocked(true); onSaved(); }
    catch { setLocalError("Could not clear the recovery record. No new update was submitted."); }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4">
      <div role="dialog" aria-modal="true" className="card w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2>{ticket.title}</h2>
          <button type="button" aria-label="Close maintenance dialog" onClick={onClose} className="text-text-secondary hover:text-text-primary">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary">
            {ticket.roomNumber ? `Room ${ticket.roomNumber}` : "General"}
          </p>
          {blocked && <p role="alert" className="text-sm text-danger">The update recovery record is invalid or unavailable, or was cleared after verification. Refresh before editing.</p>}
          {mismatch && <p role="alert" className="text-sm text-danger">A saved update belongs to another ticket, hotel or user. Recover it in its original context before making a new update.</p>}
          {attempt && !mismatch && <div role="status" className="text-sm text-text-secondary"><p>Saved update for ticket {attempt.ticketId}; retry uses these original details:</p><p>Status: {attempt.payload.status}; assignee: {attempt.payload.assigneeId === undefined ? "unchanged" : attempt.payload.assigneeId ?? "unassigned"}; cost: {attempt.payload.cost ?? "not set"}.</p><p>Notes: {attempt.payload.description || "none"}</p></div>}
          <fieldset disabled={!!attempt || blocked || !ready} className="space-y-3 disabled:opacity-60">
          <div>
            <label className="block text-sm font-medium mb-1.5">Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass()}>
              {COLUMNS.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">Assigned to</label>
            <select value={assigneeChoice} onChange={(e) => setAssigneeChoice(e.target.value)} className={inputClass()}>
              {ticket.assigneeUnavailable && <option value="unavailable">Unavailable assignee — keep unchanged</option>}
              <option value="none">Unassigned</option>
              {staff.map((s) => (
                <option key={s.id} value={`user:${s.id}`}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">Cost (optional; currency not recorded)</label>
            <input type="number" value={cost} onChange={(e) => setCost(e.target.value)} className={inputClass()} />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1.5">Notes</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className={inputClass()} />
          </div>
          </fieldset>
          {localError && <p role="alert" className="text-sm text-danger">{localError}</p>}
          <button onClick={save} disabled={loading || blocked || mismatch || !ready} className="btn-primary w-full">
            {loading ? "Saving..." : attempt ? "Retry same update" : "Save Changes"}
          </button>
          {attempt && !mismatch && <button type="button" onClick={clearVerifiedAttempt} disabled={loading} className="text-xs underline">Clear recovery after manager verification</button>}
        </div>
      </div>
    </div>
  );
}
