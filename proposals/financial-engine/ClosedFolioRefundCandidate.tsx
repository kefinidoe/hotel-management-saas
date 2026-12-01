"use client";

import { useEffect, useRef, useState } from "react";

/** UNMOUNTED REVIEW-ONLY candidate. The referenced endpoints do not exist.
 * Browser storage is neither authoritative nor proof of disbursement. */
type Input = { paymentId: string; amount: string; reason: string };
type State = "PENDING" | "PROCESSING" | "UNKNOWN" | "SUCCEEDED" | "FAILED" | "UNCONFIRMED";
type Attempt = { version: 1; hotelId: string; actorId: string; folioId: string; key: string; body: Input; operationId?: string; status?: State };
const validId = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
const states: State[] = ["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED", "UNCONFIRMED"];
function validInput(value: unknown): value is Input {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).sort().join(",") === "amount,paymentId,reason" && validId(v.paymentId) && typeof v.amount === "string" && /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(v.amount) && Number(v.amount) > 0 && typeof v.reason === "string" && v.reason.trim() === v.reason && v.reason.length >= 5 && v.reason.length <= 2000;
}
function saved(raw: string | null, hotelId: string, actorId: string): Attempt | null {
  if (raw === null) return null;
  const a = JSON.parse(raw) as Attempt;
  if (!a || a.version !== 1 || a.hotelId !== hotelId || a.actorId !== actorId || !validId(a.folioId) || !validId(a.key, 128) || a.key.length < 4 || !validInput(a.body) || (a.operationId !== undefined && !validId(a.operationId)) || (a.status !== undefined && (!a.operationId || !states.includes(a.status)))) throw new Error("Saved refund request is invalid. Investigate before another attempt.");
  return a;
}
function result(value: unknown): { operationId: string; status: State; replay: boolean } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid refund response.");
  const r = value as Record<string, unknown>;
  if (!validId(r.operationId) || typeof r.status !== "string" || !states.includes(r.status as State) || typeof r.replay !== "boolean") throw new Error("Invalid refund response.");
  return r as { operationId: string; status: State; replay: boolean };
}
export default function ClosedFolioRefundCandidate({ hotelId, actorId, folioId, payments }: { hotelId: string; actorId: string; folioId: string; payments: { id: string; label: string }[] }) {
  const storageKey = `hms:pending-refund:v1:${encodeURIComponent(hotelId)}:${encodeURIComponent(actorId)}`;
  const lockKey = `hms:refund:v1:${hotelId}:${actorId}`;
  const path = `/api/folios/${encodeURIComponent(folioId)}/refunds`;
  const headers = { "Content-Type": "application/json", "X-Expected-Hotel-Id": hotelId, "X-Expected-Actor-Id": actorId };
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null), [pending, setPending] = useState<Attempt | null>(null);
  const [paymentId, setPaymentId] = useState(""), [amount, setAmount] = useState(""), [reason, setReason] = useState("");
  const alive = useRef(false), busyRef = useRef(false), identity = useRef({ hotelId, actorId, folioId });
  identity.current = { hotelId, actorId, folioId };
  const current = () => alive.current && identity.current.hotelId === hotelId && identity.current.actorId === actorId && identity.current.folioId === folioId;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    setReady(false); setPending(null); setError(null); setBusy(false); busyRef.current = false;
    try { setPending(saved(localStorage.getItem(storageKey), hotelId, actorId)); }
    catch { setError("Saved refund request is unavailable or invalid. Investigate before another attempt."); }
    setReady(true);
    const changed = (e: StorageEvent) => {
      if (e.key !== storageKey && e.key !== null) return;
      try { setPending(saved(localStorage.getItem(storageKey), hotelId, actorId)); }
      catch { setError("Saved refund request is unavailable or invalid. Investigate before another attempt."); }
    };
    window.addEventListener("storage", changed); return () => window.removeEventListener("storage", changed);
  }, [storageKey, hotelId, actorId, folioId]);
  async function execute(input?: Input) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(null);
    try {
      if (!navigator.locks) throw new Error("Browser coordination is unavailable. No request was sent.");
      await navigator.locks.request(lockKey, { mode: "exclusive", ifAvailable: true }, async lock => {
        if (!lock) throw new Error("Another tab is processing a refund. No request was sent.");
        let attempt = saved(localStorage.getItem(storageKey), hotelId, actorId);
        if (attempt && input) throw new Error("Recover the saved request before submitting another.");
        if (attempt && attempt.folioId !== folioId) throw new Error("Recover the saved request in its original folio.");
        if (!attempt) {
          if (!input || !validInput(input)) throw new Error("Enter valid refund details.");
          attempt = { version: 1, hotelId, actorId, folioId, key: crypto.randomUUID(), body: input };
          try { localStorage.setItem(storageKey, JSON.stringify(attempt)); }
          catch { throw new Error("Recovery storage is unavailable. No request was sent."); }
        }
        if (!current()) return;
        setPending(attempt);
        // Without an operation ID replay the exact request and key. Once known,
        // use lookup-only recovery; never initiate a second provider dispatch.
        const lookup = !!attempt.operationId;
        const response = await fetch(lookup ? `${path}/reconcile` : path, { method: "POST", cache: "no-store", headers: { ...headers, ...(lookup ? {} : { "Idempotency-Key": attempt.key }) }, body: JSON.stringify(lookup ? { operationId: attempt.operationId } : attempt.body) });
        if (!response.ok) throw new Error("Refund outcome is unconfirmed. Preserve the request and investigate or retry it exactly.");
        const r = result(await response.json());
        if (attempt.operationId && attempt.operationId !== r.operationId) throw new Error("Refund response does not match the saved operation. Investigate.");
        if (!current()) return;
        attempt = { ...attempt, operationId: r.operationId, status: r.status };
        localStorage.setItem(storageKey, JSON.stringify(attempt)); setPending(attempt);
      });
    } catch (e) { if (current()) setError(e instanceof Error ? e.message : "Refund outcome is unconfirmed. Preserve the request."); }
    finally { if (current()) { busyRef.current = false; setBusy(false); } }
  }
  async function acknowledge() {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(null);
    try {
      if (!navigator.locks) throw new Error("Browser coordination is unavailable. Saved request was retained.");
      await navigator.locks.request(lockKey, { mode: "exclusive", ifAvailable: true }, async lock => {
        if (!lock) throw new Error("Another tab is processing this refund.");
        const attempt = saved(localStorage.getItem(storageKey), hotelId, actorId);
        if (!attempt || attempt.folioId !== folioId || !attempt.operationId || !["SUCCEEDED", "FAILED"].includes(attempt.status ?? "") || !pending || pending.key !== attempt.key || pending.operationId !== attempt.operationId || pending.status !== attempt.status) throw new Error("Saved refund status changed. Recheck it before acknowledging.");
        if (!current()) return;
        localStorage.removeItem(storageKey); setPending(null); setAmount(""); setReason("");
      });
    } catch (e) { if (current()) setError(e instanceof Error ? e.message : "Saved request was retained."); }
    finally { if (current()) { busyRef.current = false; setBusy(false); } }
  }
  return <section aria-label="Closed folio refund review">
    <h3>Refund review candidate</h3>
    <p>Recorded status is not proof of external disbursement. Verify provider evidence separately. A reversal is not a refund.</p>
    {error && <p role="alert">{error}</p>}
    {pending ? <div>
      <p>Saved request for folio {pending.folioId}. {pending.operationId ? `Operation ${pending.operationId}; recorded status ${pending.status}.` : "No operation ID confirmed yet."}</p>
      <button type="button" disabled={busy || pending.folioId !== folioId} onClick={() => void execute()}>{pending.operationId ? "Check recorded status" : "Retry exact request"}</button>
      {pending.operationId && (pending.status === "SUCCEEDED" || pending.status === "FAILED") && <button type="button" disabled={busy || pending.folioId !== folioId} onClick={() => void acknowledge()}>Acknowledge recorded status and clear local recovery</button>}
      <p>Unconfirmed attempts remain saved. Clearing a terminal recorded status is not confirmation of a payout.</p>
    </div> : <form onSubmit={e => { e.preventDefault(); void execute({ paymentId, amount, reason: reason.trim() }); }}>
      <label>Original payment <select value={paymentId} onChange={e => setPaymentId(e.target.value)}><option value="">Select payment</option>{payments.map(payment => <option value={payment.id} key={payment.id}>{payment.label}</option>)}</select></label>
      <label>Amount <input value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label>Reason <textarea value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button type="submit" disabled={!ready || busy || !!error}>Initiate refund</button>
    </form>}
  </section>;
}
