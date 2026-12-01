"use client";

import Decimal from "decimal.js";
import { validInventoryRecoveryResponse } from "@/lib/inventory-recovery-response";
import { createContext, useCallback, useContext, useEffect, useState } from "react";

type Operation = "INVENTORY_METADATA" | "INVENTORY_REMOVE" | "RESERVATION_CHECK_OUT" | "OPENING_BALANCE" | "PURCHASE" | "WASTAGE" | "ADJUSTMENT" | "EXPENSE_CREATE" | "EXPENSE_REVIEW" | "RESERVATION_CREATE" | "RESERVATION_UPDATE" | "GUEST_ARCHIVE" | "HOUSEKEEPING_UPDATE" | "STAFF_INVITATION" | "STAFF_INVITATION_CREATE" | "STAFF_MEMBERSHIP_UPDATE" | "STAFF_MEMBERSHIP_REMOVE";
type Attempt = { version: 1; hotelId: string; actorId: string; operation: Operation; path: string; method: "POST" | "PATCH" | "PUT" | "DELETE"; key: string; body: string; createdAt: number };
type Context = { blocked: boolean; submit: (operation: Operation, path: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown) => Promise<Response> };
const RecoveryContext = createContext<Context | null>(null);

function matchesPath(a: Attempt): boolean {
  if (a.operation === "OPENING_BALANCE") return a.method === "POST" && a.path === "/api/inventory";
  if (a.operation === "INVENTORY_METADATA") return a.method === "PATCH" && /^\/api\/inventory\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "INVENTORY_REMOVE") return a.method === "DELETE" && /^\/api\/inventory\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "PURCHASE") return a.method === "POST" && a.path === "/api/purchases";
  if (a.operation === "WASTAGE") return a.method === "POST" && a.path === "/api/wastage";
  if (a.operation === "RESERVATION_CHECK_OUT") return a.method === "POST" && a.path === "/api/check-out";
  if (a.operation === "RESERVATION_CREATE") return a.method === "POST" && a.path === "/api/reservations";
  if (a.operation === "RESERVATION_UPDATE") return a.method === "PUT" && /^\/api\/reservations\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "HOUSEKEEPING_UPDATE") return a.method === "PUT" && /^\/api\/housekeeping\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "STAFF_INVITATION_CREATE") return a.method === "POST" && a.path === "/api/staff";
  if (a.operation === "STAFF_MEMBERSHIP_REMOVE") return a.method === "DELETE" && /^\/api\/staff\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "STAFF_MEMBERSHIP_UPDATE") return a.method === "PATCH" && /^\/api\/staff\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "STAFF_INVITATION") return (a.method === "PATCH" || a.method === "DELETE") && /^\/api\/staff\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "GUEST_ARCHIVE") return a.method === "PATCH" && /^\/api\/guests\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "EXPENSE_REVIEW") return a.method === "PATCH" && /^\/api\/expenses\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
  if (a.operation === "EXPENSE_CREATE") return a.method === "POST" && a.path === "/api/expenses";
  return a.operation === "ADJUSTMENT" && a.method === "PATCH" && /^\/api\/inventory\/[a-zA-Z0-9_-]{1,100}$/.test(a.path);
}

export function readDurableAttempt(storage: Storage, storageKey: string, hotelId: string, actorId: string): Attempt | null {
  const raw = storage.getItem(storageKey);
  if (raw === null) return null;
  let a: Attempt;
  try { a = JSON.parse(raw); } catch { throw new Error("Saved recovery data is unreadable. Do not create a new transaction; reconcile it first."); }
  if (!a || a.version !== 1 || a.hotelId !== hotelId || a.actorId !== actorId || typeof a.key !== "string" || a.key.length < 4 || a.key.length > 128 ||
      typeof a.body !== "string" || a.body.length > 16000 || typeof a.createdAt !== "number" || !matchesPath(a)) {
    throw new Error("Saved recovery data is invalid. Do not create a new transaction; reconcile it first.");
  }
  try { const body = JSON.parse(a.body); if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error(); }
  catch { throw new Error("Saved request is invalid. Do not create a new transaction; reconcile it first."); }
  return a;
}

export function DurableMutationProvider({ hotelId, actorId, children }: { hotelId: string; actorId: string; children: React.ReactNode }) {
  const storageKey = `hms:pending-mutation:v1:${encodeURIComponent(hotelId)}:${encodeURIComponent(actorId)}`;
  const [pending, setPending] = useState<Attempt | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    try { setPending(readDurableAttempt(window.localStorage, storageKey, hotelId, actorId)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : "Recovery storage is unavailable."); }
    finally { setReady(true); }
  }, [storageKey, hotelId, actorId]);
  useEffect(() => {
    refresh();
    const listener = (event: StorageEvent) => { if (event.key === storageKey || event.key === null) refresh(); };
    window.addEventListener("storage", listener);
    return () => window.removeEventListener("storage", listener);
  }, [storageKey, refresh]);

  async function locked<T>(work: () => Promise<T>): Promise<T> {
    if (!navigator.locks) throw new Error("This browser cannot safely coordinate recovery across tabs; no request was sent.");
    return navigator.locks.request(`hms:mutation:${hotelId}:${actorId}`, { mode: "exclusive", ifAvailable: true }, async (lock) => {
      if (!lock) throw new Error("Another tab is processing an operation; no new request was sent.");
      return work();
    });
  }

  async function send(attempt: Attempt): Promise<Response> {
    const housekeeping = attempt.operation === "HOUSEKEEPING_UPDATE" ? JSON.parse(attempt.body) as { expectedStatus?: unknown; expectedUpdatedAt?: unknown; data?: unknown } : null;
    if (housekeeping && (typeof housekeeping.expectedStatus !== "string" || typeof housekeeping.expectedUpdatedAt !== "string" || !housekeeping.data || typeof housekeeping.data !== "object" || Array.isArray(housekeeping.data))) throw new Error("Saved task request is invalid; reconcile it first.");
    const staffRemoval = attempt.operation === "STAFF_MEMBERSHIP_REMOVE" ? JSON.parse(attempt.body) as { expectedRole?: unknown; expectedStatus?: unknown; expectedUserId?: unknown } : null;
    if (staffRemoval && (typeof staffRemoval.expectedRole !== "string" || typeof staffRemoval.expectedStatus !== "string" || typeof staffRemoval.expectedUserId !== "string" || !staffRemoval.expectedUserId)) throw new Error("Saved staff removal is invalid; reconcile it first.");
    const staffUpdate = attempt.operation === "STAFF_MEMBERSHIP_UPDATE" ? JSON.parse(attempt.body) as { expectedRole?: unknown; expectedStatus?: unknown; data?: Record<string, unknown> } : null;
    if (staffUpdate && (typeof staffUpdate.expectedRole !== "string" || typeof staffUpdate.expectedStatus !== "string" || !staffUpdate.data || typeof staffUpdate.data !== "object" || Array.isArray(staffUpdate.data) || Object.keys(staffUpdate.data).length !== 1 || !(typeof staffUpdate.data.role === "string" || staffUpdate.data.status === "SUSPENDED"))) throw new Error("Saved staff request is invalid; reconcile it first.");
    const staffInvitation = attempt.operation === "STAFF_INVITATION" ? JSON.parse(attempt.body) as { intent?: unknown; version?: unknown } : null;
    if (staffInvitation && !((attempt.method === "DELETE" && staffInvitation.intent === "revoke-invitation" && typeof staffInvitation.version === "string" && !!staffInvitation.version) || (attempt.method === "PATCH" && ((staffInvitation.intent === "renew-expired" && typeof staffInvitation.version === "string" && !!staffInvitation.version) || (staffInvitation.intent === "no-invitation" && staffInvitation.version === null))))) throw new Error("Saved invitation request is invalid; reconcile it first.");
    if (attempt.operation === "STAFF_INVITATION_CREATE") {
      const saved = JSON.parse(attempt.body) as Record<string, unknown>;
      if (Object.hasOwn(saved, "password")) throw new Error("Saved invitation data must not contain a password; reconcile it first.");
    }
    const response = await fetch(attempt.path, { method: attempt.method, headers: {
      "Content-Type": "application/json", "Idempotency-Key": attempt.key,
      "X-Expected-Hotel-Id": hotelId, "X-Expected-Actor-Id": actorId,
      ...(housekeeping ? { "X-Expected-Task-Status": housekeeping.expectedStatus as string, "X-Expected-Task-Updated-At": housekeeping.expectedUpdatedAt as string } : {}),
      ...(attempt.operation === "STAFF_INVITATION_CREATE" ? { "X-Staff-Create-Intent": "invite-existing" } : {}),
      ...(staffRemoval ? { "X-Staff-Removal-Intent": "remove-membership", "X-Expected-Staff-Role": staffRemoval.expectedRole as string, "X-Expected-Staff-Status": staffRemoval.expectedStatus as string, "X-Expected-Staff-User-Id": staffRemoval.expectedUserId as string } : {}),
      ...(staffUpdate ? { "X-Expected-Staff-Role": staffUpdate.expectedRole as string, "X-Expected-Staff-Status": staffUpdate.expectedStatus as string } : {}),
      ...(staffInvitation ? { [attempt.method === "DELETE" ? "X-Staff-Removal-Intent" : "X-Staff-Reinvite-Intent"]: staffInvitation.intent as string, ...(staffInvitation.version ? { "X-Expected-Invitation-Id": staffInvitation.version as string } : {}) } : {}),
    }, body: staffInvitation ? (attempt.method === "PATCH" ? JSON.stringify({ reinvite: true }) : undefined) : housekeeping ? JSON.stringify(housekeeping.data) : staffUpdate ? JSON.stringify(staffUpdate.data) : staffRemoval ? undefined : attempt.body });
    if (response.ok) {
      // Do not discard a claim on an invalid or truncated success response.
      const value: unknown = await response.clone().json();
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Unrecognized response; keep the saved attempt and retry it.");
      if (attempt.operation === "INVENTORY_METADATA") {
        const expected = JSON.parse(attempt.body) as {data?: {name?: unknown;category?: unknown;supplier?: unknown;reorderLevel?: unknown;costPerUnit?: unknown}};
        const actual = value as {id?: unknown;name?: unknown;category?: unknown;supplier?: unknown;reorderLevel?: unknown;costPerUnit?: unknown;auditId?: unknown};
        const desired=expected.data;
        let numericMatches=false;
        try {
          if (desired && [desired.reorderLevel,desired.costPerUnit,actual.reorderLevel,actual.costPerUnit].every(x=>(typeof x === "string" && !!x.trim()) || typeof x === "number")) {
            const a=new Decimal(desired.reorderLevel as string|number), b=new Decimal(desired.costPerUnit as string|number), c=new Decimal(actual.reorderLevel as string|number), d=new Decimal(actual.costPerUnit as string|number);
            numericMatches=[a,b,c,d].every(x=>x.isFinite()) && a.eq(c) && b.eq(d);
          }
        } catch { numericMatches=false; }
        if (response.status!==200 || actual.id!==attempt.path.slice("/api/inventory/".length) || !desired || typeof desired.name!=="string" || typeof desired.category!=="string" || actual.name!==desired.name.trim() || actual.category!==desired.category.trim() || actual.supplier!==(typeof desired.supplier === "string" ? desired.supplier.trim() || null : null) || typeof actual.auditId!=="string" || !actual.auditId.trim() || !numericMatches) throw new Error("Unrecognized inventory edit response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "INVENTORY_REMOVE") {
        const actual = value as {id?: unknown; mode?: unknown};
        if (response.status !== 200 || actual.id !== attempt.path.slice("/api/inventory/".length) || !["deleted", "deactivated"].includes(String(actual.mode))) throw new Error("Unrecognized removal response; keep the saved attempt and retry it.");
      }
      if (["OPENING_BALANCE", "PURCHASE", "WASTAGE", "ADJUSTMENT"].includes(attempt.operation)) {
        const operation = attempt.operation as "OPENING_BALANCE" | "PURCHASE" | "WASTAGE" | "ADJUSTMENT";
        if (!validInventoryRecoveryResponse(operation, attempt.path, response.status, JSON.parse(attempt.body), value, hotelId, actorId)) throw new Error("Unrecognized inventory response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "RESERVATION_CHECK_OUT") {
        const expected = JSON.parse(attempt.body) as { reservationId?: unknown; expectedFolioBalances?: unknown };
        const actual = value as { ok?: unknown; reservationId?: unknown; folioId?: unknown; folioIds?: unknown; required?: unknown; paid?: unknown; balance?: unknown; replay?: unknown };
        const ids = Array.isArray(expected.expectedFolioBalances) ? expected.expectedFolioBalances.map(entry => entry && typeof entry === "object" ? (entry as { folioId?: unknown }).folioId : null) : [];
        if (actual.ok !== true || actual.reservationId !== expected.reservationId || typeof actual.folioId !== "string" || !Array.isArray(actual.folioIds) || !actual.folioIds.length || actual.folioIds.some(id => typeof id !== "string" || !ids.includes(id)) || !actual.folioIds.includes(actual.folioId) || new Set(actual.folioIds).size !== actual.folioIds.length || [actual.required, actual.paid, actual.balance].some(amount => typeof amount !== "number" || !Number.isFinite(amount)) || typeof actual.replay !== "boolean") throw new Error("Unrecognized checkout response; keep the saved attempt and retry it.");
        try {
          if (!Array.isArray(expected.expectedFolioBalances) || !ids.length || new Set(ids).size !== ids.length) throw new Error();
          const balance = expected.expectedFolioBalances.reduce<Decimal>((sum, entry) => {
            if (!entry || typeof entry !== "object" || typeof entry.balance !== "string" || !/^-?\d+(?:\.\d{1,2})?$/.test(entry.balance)) throw new Error();
            return sum.plus(entry.balance);
          }, new Decimal(0));
          if (!balance.eq(String(actual.balance)) || !new Decimal(String(actual.required)).minus(String(actual.paid)).eq(String(actual.balance))) throw new Error();
        } catch { throw new Error("Unrecognized checkout response; keep the saved attempt and retry it."); }
      }
      if (attempt.operation === "RESERVATION_CREATE") {
        const actual = value as { id?: unknown; code?: unknown };
        if (typeof actual.id !== "string" || !actual.id.trim() || typeof actual.code !== "string" || !actual.code.trim()) {
          throw new Error("Unrecognized reservation response; keep the saved attempt and retry it.");
        }
      }
      if (attempt.operation === "RESERVATION_UPDATE") {
        const expected = JSON.parse(attempt.body) as { status?: unknown; roomId?: unknown; checkInDate?: unknown; checkOutDate?: unknown };
        const actual = value as { id?: unknown; status?: unknown; roomId?: unknown; checkInDate?: unknown; checkOutDate?: unknown };
        const matches = expected.status !== undefined ? actual.status === expected.status : actual.roomId === expected.roomId && actual.checkInDate === expected.checkInDate && actual.checkOutDate === expected.checkOutDate;
        if (actual.id !== attempt.path.slice("/api/reservations/".length) || !matches) throw new Error("Unrecognized reservation change response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "HOUSEKEEPING_UPDATE") {
        const expected = housekeeping!.data as { status?: unknown };
        const actual = value as { id?: unknown; status?: unknown };
        if (actual.id !== attempt.path.slice("/api/housekeeping/".length) || typeof actual.status !== "string" || (expected.status !== undefined && actual.status !== expected.status)) throw new Error("Unrecognized task response; keep the saved attempt and retry it.");
      }
      if (staffRemoval) {
        const actual = value as { id?: unknown; ok?: unknown; mode?: unknown };
        if (actual.id !== attempt.path.slice("/api/staff/".length) || actual.ok !== true || !["deleted", "suspended"].includes(actual.mode as string)) throw new Error("Unrecognized staff removal response; keep the saved attempt and retry it.");
      }
      if (staffUpdate) {
        const actual = value as { id?: unknown; userId?: unknown; role?: unknown; status?: unknown };
        if (actual.id !== attempt.path.slice("/api/staff/".length) || typeof actual.userId !== "string" || !actual.userId.trim() || actual.role !== (staffUpdate.data!.role ?? staffUpdate.expectedRole) || actual.status !== (staffUpdate.data!.status ?? staffUpdate.expectedStatus)) throw new Error("Unrecognized staff response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "STAFF_INVITATION_CREATE") {
        const expected = JSON.parse(attempt.body) as { role?: unknown };
        const actual = value as { id?: unknown; userId?: unknown; role?: unknown; status?: unknown; invitationPending?: unknown; invitationVersion?: unknown };
        if (response.status !== 202 || typeof actual.id !== "string" || !actual.id.trim() || typeof actual.userId !== "string" || !actual.userId.trim() || actual.role !== expected.role || actual.status !== "SUSPENDED" || actual.invitationPending !== true || typeof actual.invitationVersion !== "string" || !actual.invitationVersion.trim()) throw new Error("Unrecognized invitation response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "STAFF_INVITATION") {
        const actual = value as { id?: unknown; status?: unknown; invitationPending?: unknown; invitationVersion?: unknown; ok?: unknown; mode?: unknown };
        if (actual.id !== attempt.path.slice("/api/staff/".length) || (attempt.method === "PATCH" ? actual.status !== "SUSPENDED" || actual.invitationPending !== true || typeof actual.invitationVersion !== "string" || !actual.invitationVersion.trim() : actual.ok !== true || actual.mode !== "suspended")) throw new Error("Unrecognized invitation response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "GUEST_ARCHIVE") {
        const expected = JSON.parse(attempt.body) as { isArchived?: unknown };
        const actual = value as { id?: unknown; isArchived?: unknown };
        if (actual.id !== attempt.path.slice("/api/guests/".length) || typeof expected.isArchived !== "boolean" || actual.isArchived !== expected.isArchived) throw new Error("Unrecognized guest update response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "EXPENSE_CREATE") {
        const expected = JSON.parse(attempt.body) as { category?: unknown; description?: unknown; amount?: unknown; paymentMethod?: unknown; supplier?: unknown; reference?: unknown };
        const actual = value as { id?: unknown; hotelId?: unknown; requestedById?: unknown; status?: unknown; category?: unknown; description?: unknown; amount?: unknown; paymentMethod?: unknown; supplier?: unknown; reference?: unknown; createdAt?: unknown };
        const amount = typeof actual.amount === "string" || typeof actual.amount === "number" ? Number(actual.amount) : NaN;
        const expectedAmount = typeof expected.amount === "string" || typeof expected.amount === "number" ? Number(expected.amount) : NaN;
        if (response.status !== 201 || typeof actual.id !== "string" || !actual.id.trim() || actual.hotelId !== hotelId || actual.requestedById !== actorId || actual.status !== "PENDING_APPROVAL" || actual.category !== expected.category || actual.description !== expected.description || actual.paymentMethod !== expected.paymentMethod || actual.supplier !== (expected.supplier || null) || actual.reference !== (expected.reference || null) || !Number.isFinite(amount) || !Number.isFinite(expectedAmount) || amount !== expectedAmount || typeof actual.createdAt !== "string" || !Number.isFinite(Date.parse(actual.createdAt))) throw new Error("Unrecognized expense response; keep the saved attempt and retry it.");
      }
      if (attempt.operation === "EXPENSE_REVIEW") {
        const expected = JSON.parse(attempt.body) as { status?: unknown };
        const actual = value as { id?: unknown; status?: unknown };
        if (actual.id !== attempt.path.slice("/api/expenses/".length) || actual.status !== expected.status ||
            (actual.status !== "APPROVED" && actual.status !== "REJECTED")) {
          throw new Error("Unrecognized review response; keep the saved attempt and retry it.");
        }
      }
      window.localStorage.removeItem(storageKey);
      setPending(null);
    }
    return response;
  }

  async function submit(operation: Operation, path: string, method: "POST" | "PATCH" | "PUT" | "DELETE", body: unknown): Promise<Response> {
    return locked(async () => {
      const serialized = JSON.stringify(body);
      if (typeof serialized !== "string" || serialized.length > 16000) throw new Error("The request is too large to save for recovery; no request was sent.");
      const old = readDurableAttempt(window.localStorage, storageKey, hotelId, actorId);
      if (old && (old.operation !== operation || old.path !== path || old.method !== method || old.body !== serialized)) {
        throw new Error("A previous request is unresolved. Use the recovery panel before creating another transaction.");
      }
      const attempt: Attempt = old ?? { version: 1, hotelId, actorId, operation, path, method, key: crypto.randomUUID(), body: serialized, createdAt: Date.now() };
      if (!matchesPath(attempt)) throw new Error("Invalid operation; no request was sent.");
      window.localStorage.setItem(storageKey, JSON.stringify(attempt));
      // Verify storage before sending: this fails closed for disabled/quota-limited storage.
      if (window.localStorage.getItem(storageKey) !== JSON.stringify(attempt)) throw new Error("Could not persist the request; no request was sent.");
      setPending(attempt);
      return send(attempt);
    });
  }

  async function retry() {
    setBusy(true); setError(null);
    try {
      await locked(async () => {
        const attempt = readDurableAttempt(window.localStorage, storageKey, hotelId, actorId);
        if (!attempt) { setPending(null); return; }
        const response = await send(attempt);
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw new Error(data?.error || `Recovery was not confirmed (HTTP ${response.status}). The attempt is preserved.`);
        }
        window.location.reload();
      });
    } catch (e) { setError(e instanceof Error ? e.message : "Recovery failed; the attempt is preserved."); }
    finally { setBusy(false); }
  }

  async function markReconciled() {
    if (!window.confirm("Only continue after independently verifying this attempt's outcome in its original hotel. Clear the saved recovery record?")) return;
    setBusy(true);
    try { await locked(async () => { window.localStorage.removeItem(storageKey); setPending(null); setError(null); }); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not clear the record."); }
    finally { setBusy(false); }
  }

  return <RecoveryContext.Provider value={{ submit, blocked: !ready || !!pending || !!error }}>
    {(pending || error) && <div role="alert" className="card mb-4 border-warning">
      <p>{pending ? `Unresolved ${pending.operation.replaceAll("_", " ").toLowerCase()} request. Do not create another until this is verified.` : "Transaction recovery is unavailable."}</p>
      {error && <p className="text-danger text-sm">{error}</p>}
      {pending?.operation === "STAFF_INVITATION_CREATE" && <p className="text-xs">The invited person’s details are stored on this device until resolved. Use a trusted device; no password is saved.</p>}
      {pending?.operation === "EXPENSE_CREATE" && <p className="text-xs">Expense details, including supplier and reference, are stored on this device until resolved. Use a trusted device.</p>}
      {pending?.operation === "HOUSEKEEPING_UPDATE" && <p className="text-xs">This device stores the task request and any defect description until it is resolved. Use a trusted device.</p>}
      {pending?.operation === "RESERVATION_CREATE" && <p className="text-xs">This device stores the guest details in this request until it is resolved. Use a trusted device.</p>}
      {pending && <><details><summary>Details for reconciliation</summary><pre className="whitespace-pre-wrap text-xs">{pending.body}</pre><p className="text-xs">Key: {pending.key}</p></details>
        <button type="button" disabled={busy} onClick={retry} className="btn-primary mr-2">Retry saved request</button>
        <button type="button" disabled={busy} onClick={markReconciled} className="btn-secondary">Mark independently reconciled</button></>}
    </div>}
    {children}
  </RecoveryContext.Provider>;
}

export function useDurableMutation(): Context {
  const context = useContext(RecoveryContext);
  if (!context) throw new Error("A verified hotel and user are required for transaction recovery.");
  return context;
}
