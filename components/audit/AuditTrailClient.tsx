"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";
import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, RefreshCw, Search, X } from "lucide-react";
import { getAuditActionLabel, summariseAuditMetadata } from "@/lib/audit-export";

interface AuditEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorName: string;
  actorEmail: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export default function AuditTrailClient({ hotelName }: { hotelName: string }) {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildQueryString = useCallback(
    (extras?: { cursor?: string | null; format?: "csv" }) => {
      const params = new URLSearchParams();
      if (filter) params.set("action", filter);
      if (searchQuery) params.set("q", searchQuery);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      if (extras?.cursor) params.set("cursor", extras.cursor);
      if (extras?.format) params.set("format", extras.format);
      const qs = params.toString();
      return qs ? `?${qs}` : "";
    },
    [filter, searchQuery, fromDate, toDate]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/audit-logs${buildQueryString()}`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          res.status === 403
            ? "Only the hotel owner or an administrator can read the audit trail."
            : (body && typeof body.error === "string" && body.error) ||
                `Could not load the audit trail (HTTP ${res.status}).`
        );
      }
      const data = (await res.json()) as {
        logs: AuditEntry[];
        actions: string[];
        hasMore?: boolean;
        nextCursor?: string | null;
      };
      setEntries(Array.isArray(data.logs) ? data.logs : []);
      setActions(Array.isArray(data.actions) ? data.actions : []);
      setHasMore(Boolean(data.hasMore));
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load the audit trail.");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    void load();
  }, [load]);

  async function loadMore() {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError(null);
    try {
      const res = await fetch(`/api/audit-logs${buildQueryString({ cursor: nextCursor })}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        throw new Error(`Could not load older audit entries (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as {
        logs: AuditEntry[];
        hasMore?: boolean;
        nextCursor?: string | null;
      };
      const incoming = Array.isArray(data.logs) ? data.logs : [];
      setEntries((prev) => {
        const seen = new Set(prev.map((row) => row.id));
        return [...prev, ...incoming.filter((row) => !seen.has(row.id))];
      });
      setHasMore(Boolean(data.hasMore));
      setNextCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
    } catch (moreError) {
      setError(
        moreError instanceof Error ? moreError.message : "Could not load older audit entries."
      );
    } finally {
      setLoadingMore(false);
    }
  }

  async function exportCsv() {
    if (exporting) return;
    setExporting(true);
    setError(null);
    try {
      const res = await fetch(`/api/audit-logs${buildQueryString({ format: "csv" })}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(
          (body && typeof body.error === "string" && body.error) ||
            `Could not export CSV (HTTP ${res.status}).`
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `audit-trail-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "Could not export audit CSV.");
    } finally {
      setExporting(false);
    }
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSearchQuery(searchDraft.trim());
  }

  function clearFilters() {
    setFilter("");
    setSearchDraft("");
    setSearchQuery("");
    setFromDate("");
    setToDate("");
  }

  const hasActiveFilters = Boolean(filter || searchQuery || fromDate || toDate);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <WorkspaceHeading section="Administration">Audit trail</WorkspaceHeading>
          <p className="mt-1 text-sm text-text-secondary">
            Who changed what at {hotelName}, newest first. Entries are written by the system and
            cannot be edited or deleted from this screen.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void exportCsv()}
            className="btn-secondary flex items-center gap-2 text-sm whitespace-nowrap"
            disabled={loading || exporting}
          >
            <Download size={14} />
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="btn-secondary flex items-center gap-2 text-sm whitespace-nowrap"
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-1 min-w-[220px] max-w-sm gap-2">
          <label className="sr-only" htmlFor="audit-search-input">
            Search audit trail
          </label>
          <div className="relative flex-1">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
            />
            <input
              id="audit-search-input"
              type="search"
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search actor, email, subject ID, or IP…"
              className="w-full rounded-control border border-border bg-surface py-1.5 pl-8 pr-3 text-sm"
            />
          </div>
          <button type="submit" className="btn-secondary text-sm whitespace-nowrap">
            Search
          </button>
        </form>

        <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
          <span>Action</span>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="rounded-control border border-border bg-surface px-3 py-1.5 text-sm text-text-primary"
          >
            <option value="">All actions</option>
            {actions.map((action) => (
              <option key={action} value={action}>
                {getAuditActionLabel(action)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
          <span>From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className="rounded-control border border-border bg-surface px-2.5 py-1.5 text-sm text-text-primary tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-text-secondary">
          <span>To</span>
          <input
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className="rounded-control border border-border bg-surface px-2.5 py-1.5 text-sm text-text-primary tabular-nums"
          />
        </label>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="btn-secondary flex items-center gap-1.5 text-sm whitespace-nowrap"
          >
            <X size={14} /> Clear
          </button>
        )}

        <span className="self-center text-sm text-text-secondary tabular-nums">
          {entries.length} {entries.length === 1 ? "entry" : "entries"}
        </span>
      </div>

      {error && (
        <div role="alert" className="card mb-4 p-4 text-sm text-danger">
          {error}
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {loading && entries.length === 0 ? (
          <p className="flex items-center gap-2 p-6 text-sm text-text-secondary">
            <Loader2 size={16} className="animate-spin" /> Loading the audit trail…
          </p>
        ) : entries.length === 0 ? (
          <p className="p-6 text-sm text-text-secondary">
            No audit entries match your filters. Staff changes, hotel settings, payments, password
            changes, and check-outs are recorded here as they happen.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-bg text-left text-xs uppercase tracking-wide text-text-secondary">
                <tr>
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Source IP</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.id} className="border-t border-border">
                    <td className="whitespace-nowrap px-4 py-3 text-text-secondary tabular-nums">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-medium text-text-primary">
                      {getAuditActionLabel(entry.action)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-text-primary">{entry.actorName}</span>
                      {entry.actorEmail && (
                        <span className="block text-xs text-text-secondary">
                          {entry.actorEmail}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">
                      {entry.entity}
                      {entry.entityId && (
                        <span className="block font-mono text-xs">{entry.entityId.slice(0, 8)}…</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-text-secondary">
                      {entry.ipAddress || "—"}
                    </td>
                    <td className="px-4 py-3 text-text-secondary">
                      {summariseAuditMetadata(entry.metadata) || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {hasMore && nextCursor && (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="btn-secondary flex items-center gap-2 text-sm whitespace-nowrap"
          >
            {loadingMore && <Loader2 size={14} className="animate-spin" />}
            {loadingMore ? "Loading older entries…" : "Load older entries"}
          </button>
        </div>
      )}
    </div>
  );
}
