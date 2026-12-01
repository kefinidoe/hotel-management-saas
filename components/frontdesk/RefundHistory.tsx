"use client";

import { useEffect, useState } from "react";
import { requestJson } from "@/lib/client-api";

type Entry = { id: string; originalPaymentId: string; amount: string; currency: string; state: "PENDING" | "PROCESSING" | "UNKNOWN" | "SUCCEEDED" | "FAILED"; createdAt: string };
type History = { available: false; refunds: [] } | { available: true; refunds: Entry[]; hasMore: boolean };
function valid(value: unknown): value is History {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  if (body.available === false) return Array.isArray(body.refunds) && body.refunds.length === 0;
  if (body.available !== true || !Array.isArray(body.refunds) || typeof body.hasMore !== "boolean") return false;
  return body.refunds.every((value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const e = value as Record<string, unknown>;
    return typeof e.id === "string" && e.id.length > 0 && typeof e.originalPaymentId === "string" && e.originalPaymentId.length > 0 &&
      typeof e.amount === "string" && /^\d{1,8}(?:\.\d{1,2})?$/.test(e.amount) && typeof e.currency === "string" && /^[A-Z]{3}$/.test(e.currency) &&
      typeof e.state === "string" && ["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"].includes(e.state) &&
      typeof e.createdAt === "string" && Number.isFinite(Date.parse(e.createdAt));
  });
}
const labels: Record<Entry["state"], string> = {
  PENDING: "Pending", PROCESSING: "Processing", UNKNOWN: "Outcome uncertain", SUCCEEDED: "Recorded as successful", FAILED: "Recorded as failed",
};

/** Read-only until refund writes, provider evidence and schema are authorized. */
export default function RefundHistory({ folioId }: { folioId: string }) {
  const [history, setHistory] = useState<History | null>(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!opened) return;
    let cancelled = false;
    setHistory(null); setFailed(false);
    requestJson<unknown>(`/api/folios/${encodeURIComponent(folioId)}/refunds`, { cache: "no-store" })
      .then(data => { if (!valid(data)) throw new Error("Invalid refund history"); if (!cancelled) setHistory(data); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [folioId, refresh, opened]);
  return <section aria-label="Refund history" className="border-t border-border pt-3 text-sm space-y-2">
    <p className="font-medium">Refund history</p>
    {!opened ? <button type="button" className="underline" onClick={() => setOpened(true)}>View refund history</button>
      : failed ? <div><p role="alert" className="text-danger">Refund history could not be loaded. Do not infer that a refund was or was not made.</p><button type="button" className="underline" onClick={() => setRefresh(value => value + 1)}>Retry refund history</button></div>
      : !history ? <p role="status" className="text-text-secondary">Loading refund history…</p>
      : !history.available ? <p className="text-text-secondary">Refunds are not available in this application yet.</p>
      : <>
        <p className="text-xs text-text-secondary">These are recorded statuses only. This view does not verify that money was returned; simulated outcomes are not real disbursements.</p>
        {history.refunds.length === 0 ? <p className="text-text-secondary">No recorded refund operations.</p> : <ul className="border border-border rounded-control divide-y divide-border">
          {history.refunds.map(entry => <li key={entry.id} className="px-3 py-2">
            <span className="font-medium">{labels[entry.state]}</span> · {entry.currency} {entry.amount} · {new Date(entry.createdAt).toLocaleString()}
            <p className="text-xs text-text-secondary">Original payment: {entry.originalPaymentId}</p>
            {entry.state === "UNKNOWN" && <p className="text-xs text-danger">Do not initiate another refund until the outcome is reconciled.</p>}
          </li>)}
        </ul>}
        {history.hasMore && <p className="text-xs text-text-secondary">Showing the latest 50 entries; older records are not shown here.</p>}
        <button type="button" className="underline" onClick={() => setRefresh(value => value + 1)}>Refresh refund history</button>
      </>}
  </section>;
}
