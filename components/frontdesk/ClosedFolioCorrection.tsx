"use client";

import { useEffect, useRef, useState } from "react";

class RecoveryError extends Error {}

type Direction = "REDUCE_DEBT" | "REDUCE_CREDIT";
type Body = { sourceItemId: string; direction: Direction; amount: string; reason: string };
type Attempt = { version: 1; hotelId: string; actorId: string; folioId: string; key: string; body: Body; confirmed?: { id: string; postingItemId: string } };
type Entry = { id: string; sourceItemId: string; postingItemId: string; amount: string; sourceTotal: string; reason: string; actorId: string; createdAt: string };
type History = { isClosed: boolean; adjustments: Entry[]; hasMore: boolean };
const identifier = (v: unknown, max = 200): v is string => typeof v === "string" && v.length > 0 && v.length <= max && v.trim() === v && !/[\x00-\x1f\x7f]/.test(v);
function validBody(body: unknown): body is Body {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const b = body as Record<string, unknown>;
  return Object.keys(b).sort().join(",") === "amount,direction,reason,sourceItemId" && identifier(b.sourceItemId) && (b.direction === "REDUCE_DEBT" || b.direction === "REDUCE_CREDIT") && typeof b.amount === "string" && /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(b.amount) && Number(b.amount) > 0 && typeof b.reason === "string" && b.reason.trim() === b.reason && b.reason.length >= 5 && b.reason.length <= 2000;
}
function parseAttempt(raw: string | null, hotelId: string, actorId: string): Attempt | null {
  if (raw === null) return null;
  const value = JSON.parse(raw) as Attempt;
  if (!value || value.version !== 1 || value.hotelId !== hotelId || value.actorId !== actorId || !identifier(value.folioId) || !identifier(value.key, 128) || value.key.length < 4 || !validBody(value.body) || (value.confirmed !== undefined && (!value.confirmed || !identifier(value.confirmed.id) || !identifier(value.confirmed.postingItemId)))) throw new Error("Saved correction is invalid; investigate before another correction.");
  return value;
}
function parseHistory(value: unknown): History {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid correction history.");
  const data = value as History;
  if (typeof data.isClosed !== "boolean" || typeof data.hasMore !== "boolean" || !Array.isArray(data.adjustments) || data.adjustments.length > 100 || !data.adjustments.every(a => a && identifier(a.id) && identifier(a.sourceItemId) && identifier(a.postingItemId) && identifier(a.actorId) && typeof a.amount === "string" && /^-?\d+\.\d{2}$/.test(a.amount) && typeof a.sourceTotal === "string" && /^-?\d+\.\d{2}$/.test(a.sourceTotal) && typeof a.reason === "string" && typeof a.createdAt === "string" && !Number.isNaN(Date.parse(a.createdAt)))) throw new Error("Invalid correction history.");
  return data;
}

export default function ClosedFolioCorrection({ hotelId, actorId, folioId, sources, onVerified }: { hotelId: string; actorId: string; folioId: string; onVerified: () => Promise<void>; sources: { id: string; description: string }[] }) {
  const storageKey = `hms:pending-closed-correction:v1:${encodeURIComponent(hotelId)}:${encodeURIComponent(actorId)}`;
  const lockKey = `hms:closed-correction:v1:${hotelId}:${actorId}`;
  const path = `/api/folios/${encodeURIComponent(folioId)}/adjustments`;
  const contextHeaders = { "X-Expected-Hotel-Id": hotelId, "X-Expected-Actor-Id": actorId };
  const [history, setHistory] = useState<History | null>(null);
  const [pending, setPending] = useState<Attempt | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState("");
  const [direction, setDirection] = useState<Direction>("REDUCE_DEBT");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const alive = useRef(true);
  const busyRef = useRef(false);
  const identity = useRef({ hotelId, actorId, folioId });
  identity.current = { hotelId, actorId, folioId };
  const current = () => alive.current && identity.current.hotelId === hotelId && identity.current.actorId === actorId && identity.current.folioId === folioId;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let cancelled = false;
    setReady(false); setHistory(null); setPending(null); setError(null); setBusy(false); busyRef.current = false;
    try { setPending(parseAttempt(localStorage.getItem(storageKey), hotelId, actorId)); }
    catch { setError("Saved correction is unavailable or invalid. Investigate it before another correction."); setReady(true); return; }
    fetch(path, { cache: "no-store", headers: contextHeaders }).then(async response => {
      if (!response.ok) throw new Error();
      const value = parseHistory(await response.json());
      if (!cancelled) setHistory(value);
    }).catch(() => { if (!cancelled) setError("Correction history is unavailable. Do not assume no corrections exist."); })
      .finally(() => { if (!cancelled) setReady(true); });
    const changed = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        try { setPending(parseAttempt(localStorage.getItem(storageKey), hotelId, actorId)); }
        catch { setError("Saved correction is unavailable or invalid. Investigate it before another correction."); }
      }
    };
    window.addEventListener("storage", changed);
    return () => { cancelled = true; window.removeEventListener("storage", changed); };
  // contextHeaders is reconstructed per render; the primitive dependencies are intentional.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, path, hotelId, actorId]);

  async function execute(body?: Body) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(null);
    try {
      if (!navigator.locks) throw new RecoveryError("This browser cannot coordinate correction recovery across tabs. No request was sent.");
      await navigator.locks.request(lockKey, { mode: "exclusive", ifAvailable: true }, async lock => {
        if (!lock) throw new RecoveryError("Another tab is processing a correction. No new request was sent.");
        let attempt = parseAttempt(localStorage.getItem(storageKey), hotelId, actorId);
        if (attempt && body) throw new RecoveryError("A saved correction already exists. Recover it before submitting another.");
        if (attempt && attempt.folioId !== folioId) throw new RecoveryError("A saved correction for another folio must be recovered first.");
        const freshAttempt = !attempt;
        if (!attempt) {
          if (!body || !validBody(body) || !history?.isClosed || history.hasMore) throw new RecoveryError("Review the full closed-folio history and correction details first.");
          attempt = { version: 1, hotelId, actorId, folioId, key: crypto.randomUUID(), body };
          try { localStorage.setItem(storageKey, JSON.stringify(attempt)); if (localStorage.getItem(storageKey) !== JSON.stringify(attempt)) throw new Error(); }
          catch { throw new RecoveryError("No correction was sent because recovery storage is unavailable."); }
        }
        if (!current()) return;
        setPending(attempt);
        if (!attempt.confirmed) {
          const response = await fetch(path, { method: "POST", headers: { ...contextHeaders, "Content-Type": "application/json", "Idempotency-Key": attempt.key }, body: JSON.stringify(attempt.body) });
          if (!response.ok) {
            const result: unknown = await response.json().catch(() => null);
            // A definitive domain rejection is safe to discard only on the
            // first submission in this execution. A retry may follow a lost
            // committed response, so it must retain the same key regardless.
            if (freshAttempt && result && typeof result === "object" && !Array.isArray(result) && (result as Record<string, unknown>).outcome === "not_recorded" && typeof (result as Record<string, unknown>).error === "string") {
              localStorage.removeItem(storageKey);
              if (localStorage.getItem(storageKey) !== null) throw new RecoveryError("The rejected request could not be cleared from recovery storage.");
              if (current()) setPending(null);
              throw new RecoveryError(`Correction was not recorded: ${(result as { error: string }).error}`);
            }
            throw new RecoveryError("Correction is unconfirmed. Preserve this attempt and retry the same request or investigate.");
          }
          const value: unknown = await response.json();
          if (!value || typeof value !== "object" || Array.isArray(value)) throw new RecoveryError("Correction response is invalid; preserve the request.");
          const result = value as Record<string, unknown>;
          if (!identifier(result.id) || !identifier(result.postingItemId) || result.folioId !== folioId || typeof result.replay !== "boolean") throw new RecoveryError("Correction response is invalid; preserve the request.");
          if (!current()) return;
          attempt = { ...attempt, confirmed: { id: result.id, postingItemId: result.postingItemId } };
          localStorage.setItem(storageKey, JSON.stringify(attempt)); setPending(attempt);
        }
        const response = await fetch(path, { cache: "no-store", headers: contextHeaders });
        if (!response.ok) throw new RecoveryError("Correction recorded, but its history could not be verified.");
        const updated = parseHistory(await response.json());
        const confirmed = attempt.confirmed!;
        const expectedAmount = Number(attempt.body.amount) * (attempt.body.direction === "REDUCE_DEBT" ? -1 : 1);
        if (!updated.isClosed || !updated.adjustments.some(a => a.id === confirmed.id && a.postingItemId === confirmed.postingItemId && a.sourceItemId === attempt!.body.sourceItemId && a.actorId === actorId && Number(a.amount) === expectedAmount && a.reason === attempt!.body.reason)) throw new RecoveryError("Correction recorded, but matching history is unavailable. Investigate before another correction.");
        if (!current()) return;
        try { await onVerified(); } catch { throw new RecoveryError("Correction recorded, but the folio could not be refreshed. Retry verification."); }
        if (!current()) return;
        localStorage.removeItem(storageKey); if (localStorage.getItem(storageKey) !== null) throw new RecoveryError("Correction verified, but the recovery record could not be cleared."); setPending(null); setHistory(updated); setAmount(""); setReason("");
      });
    } catch (e) { if (current()) setError(e instanceof RecoveryError ? e.message : "Correction is unconfirmed. Preserve the saved request and investigate or retry it exactly."); }
    finally { if (current()) { busyRef.current = false; setBusy(false); } }
  }

  return <section aria-label="Closed folio correction review">
    <h3>Closed-folio correction</h3>
    <p>A correction changes ledger balance. It does not refund or disburse money.</p>
    {error && <p role="alert">{error}</p>}
    {history && <div><h4>Correction history</h4>{history.adjustments.length === 0 ? <p>No recorded corrections.</p> : <ul>{history.adjustments.map(a => <li key={a.id}>{a.amount} · {a.reason} · {a.actorId} · source {a.sourceItemId} · posting {a.postingItemId}</li>)}</ul>}{history.hasMore && <p>History is truncated; investigate before creating a correction.</p>}</div>}
    {pending ? <div><p>Saved correction for folio {pending.folioId}; retain the same request until verified.</p><button type="button" disabled={busy || pending.folioId !== folioId} onClick={() => void execute()}>{pending.confirmed ? "Verify correction history" : "Retry same correction"}</button></div> : <form onSubmit={event => { event.preventDefault(); void execute({ sourceItemId: source, direction, amount, reason: reason.trim() }); }}>
      <label>Original charge <select value={source} onChange={e => { setError(null); setSource(e.target.value); }}><option value="">Select charge</option>{sources.map(item => <option key={item.id} value={item.id}>{item.description}</option>)}</select></label>
      <label>Correction direction <select value={direction} onChange={e => { setError(null); setDirection(e.target.value as Direction); }}><option value="REDUCE_DEBT">Reduce debt</option><option value="REDUCE_CREDIT">Reduce credit</option></select></label>
      <label>Amount <input value={amount} onChange={e => { setError(null); setAmount(e.target.value); }} /></label>
      <label>Reason <textarea value={reason} onChange={e => { setError(null); setReason(e.target.value); }} /></label>
      <button disabled={!ready || busy || !!error || !history?.isClosed || history.hasMore} type="submit">Record correction</button>
    </form>}
  </section>;
}
