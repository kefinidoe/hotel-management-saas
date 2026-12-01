"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Loader2, UserRound, CalendarRange, BedDouble } from "lucide-react";

type SearchResults = {
  guests: { id: string; fullName: string; phone: string | null; email: string | null }[];
  reservations: {
    id: string;
    code: string;
    status: string;
    checkInDate: string;
    guest: { fullName: string };
  }[];
  rooms: { id: string; number: string; status: string }[];
  incomplete?: boolean;
};

function validSearchResults(value: unknown): value is SearchResults {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const result = value as Record<string, unknown>;
  if (!Array.isArray(result.guests) || !Array.isArray(result.reservations) || !Array.isArray(result.rooms) || (result.incomplete !== undefined && typeof result.incomplete !== "boolean")) return false;
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const text = (v: unknown): v is string => typeof v === "string" && !!v.trim();
  return result.guests.length <= 5 && result.guests.every(g => obj(g) && text(g.id) && text(g.fullName) && (g.phone === null || typeof g.phone === "string") && (g.email === null || typeof g.email === "string")) &&
    result.reservations.length <= 5 && result.reservations.every(r => obj(r) && text(r.id) && text(r.code) && text(r.status) && text(r.checkInDate) && Number.isFinite(Date.parse(r.checkInDate as string)) && obj(r.guest) && text(r.guest.fullName)) &&
    result.rooms.length <= 5 && result.rooms.every(r => obj(r) && text(r.id) && text(r.number) && text(r.status));
}

const EMPTY_RESULTS: SearchResults = { guests: [], reservations: [], rooms: [] };

export default function SearchBar({ hotelId, actorId }: { hotelId: string; actorId: string }) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);
  const requestVersion = useRef(0);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResults>(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  // Close the dropdown on outside click, so it doesn't stay open while
  // the receptionist works elsewhere on the page.
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Abort is advisory: the generation guard also rejects responses from fetch
  // implementations that finish despite cancellation or a changed workspace.
  useEffect(() => {
    const version = ++requestVersion.current;
    const current = query.trim();
    setResults(EMPTY_RESULTS); setError(null);
    if (current.length < 2) { setLoading(false); return; }
    if (current.length > 100) { setLoading(false); setError("Search is limited to 100 characters."); return; }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(current)}`, {
          signal: controller.signal, cache: "no-store", headers: { "X-Expected-Hotel-Id": hotelId, "X-Expected-Actor-Id": actorId },
        });
        if (!res.ok) throw new Error(res.status === 409 ? "Your workspace or account changed. Refresh before searching." : "Search is unavailable. Try again.");
        const data: unknown = await res.json();
        if (!validSearchResults(data)) throw new Error("Search returned an invalid response. Try again.");
        if (version === requestVersion.current && !controller.signal.aborted) setResults(data);
      } catch (err) {
        if (version === requestVersion.current && !controller.signal.aborted) { setResults(EMPTY_RESULTS); setError(err instanceof Error ? err.message : "Search is unavailable. Try again."); }
      } finally { if (version === requestVersion.current && !controller.signal.aborted) setLoading(false); }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, hotelId, actorId, retry]);

  const hasResults =
    results.guests.length > 0 || results.reservations.length > 0 || results.rooms.length > 0;

  function goTo(path: string) {
    setOpen(false);
    setQuery("");
    router.push(path);
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <Search
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            requestVersion.current++;
            setResults(EMPTY_RESULTS); setError(null); setLoading(e.target.value.trim().length >= 2);
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Search guests, reservations, rooms..."
          aria-label="Search guests, reservations and rooms"
          maxLength={100}
          className="w-full rounded-control border border-border bg-bg pl-9 pr-9 py-2 text-sm
                     focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
        />
        {loading && (
          <Loader2
            size={15}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted animate-spin"
          />
        )}
      </div>

      {open && query.trim().length >= 2 && (
        <div className="absolute z-20 mt-1 w-full rounded-card border border-border bg-surface shadow-popover max-h-96 overflow-y-auto">
          {error && <p role="alert" className="px-4 py-3 text-sm text-danger">{error} <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
          {!loading && !error && results.incomplete && <p role="status" className="px-4 py-2 text-xs text-danger">Some reservations were omitted because their guest links could not be verified.</p>}
          {!loading && !error && !hasResults && (
            <p className="px-4 py-3 text-sm text-text-secondary">
              No results for “{query}”
            </p>
          )}

          {results.guests.length > 0 && (
            <div className="py-1">
              <p className="px-4 pt-2 pb-1 text-xs font-medium uppercase tracking-wide text-text-muted">
                Guests
              </p>
              {results.guests.map((g) => (
                <button
                  key={g.id}
                  onClick={() => goTo(`/dashboard/guests?highlight=${encodeURIComponent(g.id)}`)}
                  className="w-full flex items-center gap-3 px-4 py-2 text-left text-sm hover:bg-primary-50/60"
                >
                  <UserRound size={15} className="text-text-muted shrink-0" />
                  <span className="flex-1 truncate">{g.fullName}</span>
                  <span className="text-xs text-text-muted shrink-0">
                    {g.phone ?? g.email ?? ""}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.reservations.length > 0 && (
            <div className="py-1 border-t border-border">
              <p className="px-4 pt-2 pb-1 text-xs font-medium uppercase tracking-wide text-text-muted">
                Reservations
              </p>
              {results.reservations.map((r) => (
                <button
                  key={r.id}
                  onClick={() => goTo(`/dashboard/reservations?highlight=${encodeURIComponent(r.id)}`)}
                  className="w-full flex items-center gap-3 px-4 py-2 text-left text-sm hover:bg-primary-50/60"
                >
                  <CalendarRange size={15} className="text-text-muted shrink-0" />
                  <span className="flex-1 truncate">
                    {r.code} — {r.guest.fullName}
                  </span>
                  <span className="text-xs text-text-muted capitalize shrink-0">
                    {r.status.toLowerCase().replace("_", " ")}
                  </span>
                </button>
              ))}
            </div>
          )}

          {results.rooms.length > 0 && (
            <div className="py-1 border-t border-border">
              <p className="px-4 pt-2 pb-1 text-xs font-medium uppercase tracking-wide text-text-muted">
                Rooms
              </p>
              {results.rooms.map((r) => (
                <button
                  key={r.id}
                  onClick={() => goTo(`/dashboard/rooms?highlight=${encodeURIComponent(r.id)}`)}
                  className="w-full flex items-center gap-3 px-4 py-2 text-left text-sm hover:bg-primary-50/60"
                >
                  <BedDouble size={15} className="text-text-muted shrink-0" />
                  <span className="flex-1 truncate">Room {r.number}</span>
                  <span className="text-xs text-text-muted capitalize shrink-0">
                    {r.status.toLowerCase().replace("_", " ")}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}