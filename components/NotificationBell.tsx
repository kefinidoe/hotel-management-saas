"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, CheckCheck, Loader2, X } from "lucide-react";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  isBroadcast: boolean;
  createdAt: string;
}

const TYPE_DOT: Record<string, string> = {
  STOCK_ALERT: "bg-amber-500",
  MAINTENANCE: "bg-orange-500",
  BILLING: "bg-accent-500",
  RESERVATION: "bg-blue-500",
  HOUSEKEEPING: "bg-emerald-500",
  SYSTEM: "bg-slate-400",
};

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [marking, setMarking] = useState(false);
  const [broadcastReadState, setBroadcastReadState] = useState<"available" | "unavailable">("unavailable");
  const [isMobile, setIsMobile] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const loadSequence = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    update();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) throw new Error(`Could not load notifications (HTTP ${res.status}).`);
      const data = (await res.json()) as { unread: number; broadcastReadState: "available" | "unavailable"; notifications: NotificationItem[] };
      if (!Array.isArray(data.notifications) || !Number.isSafeInteger(data.unread) || data.unread < 0 || !["available", "unavailable"].includes(data.broadcastReadState)) throw new Error("Invalid notification response.");
      if (sequence !== loadSequence.current) return;
      setItems(data.notifications);
      setUnread(data.unread);
      setBroadcastReadState(data.broadcastReadState);
    } catch (loadError) {
      if (sequence === loadSequence.current) setError(loadError instanceof Error ? loadError.message : "Could not load notifications.");
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, []);

  // The badge has to be right before the panel is ever opened, so the first
  // fetch happens on mount and the panel re-uses it when opened.
  useEffect(() => {
    void load();
    const onRefresh = () => { void load(); };
    window.addEventListener("hms:notifications-refresh", onRefresh);
    return () => window.removeEventListener("hms:notifications-refresh", onRefresh);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    void load();
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!containerRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, load]);

  async function markRead(payload: { all: true } | { id: string }) {
    if (marking) return;
    setMarking(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Could not mark notifications as read. Refresh and try again.");
      // Reload authoritative state: another notification may have arrived, or
      // an idempotent replay may not have changed anything.
      await load();
    } catch {
      setError("Could not confirm notification read state. Refresh and try again.");
    } finally {
      setMarking(false);
    }
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative text-text-secondary hover:text-text-primary"
        title="Notifications"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
      >
        <Bell size={19} strokeWidth={1.8} />
        {unread > 0 && (
          <span
            data-testid="notification-badge"
            className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-danger text-white
                       text-[10px] font-semibold leading-4 text-center"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (() => {
        const panel = (
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Notifications"
            className={
              isMobile
                ? "fixed inset-x-3 top-[4.5rem] z-[60] flex max-h-[75dvh] flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
                : "absolute right-0 mt-3 flex w-96 max-h-[26rem] flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-xl z-40"
            }
          >
            <div className="flex shrink-0 items-center justify-between gap-2 px-4 py-3 border-b border-border bg-surface">
              <p className="text-sm font-semibold text-text-primary">Notifications</p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void markRead({ all: true })}
                  disabled={marking || unread === 0 || broadcastReadState === "unavailable"}
                  className="flex items-center gap-1 whitespace-nowrap text-xs font-medium text-primary-600 hover:text-primary-700 disabled:text-text-secondary disabled:cursor-not-allowed"
                >
                  <CheckCheck size={13} /> Mark all read
                </button>
                {isMobile && (
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Close notifications"
                    className="rounded-lg p-1 text-text-secondary hover:bg-surface-secondary hover:text-text-primary"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain">
              {!loading && broadcastReadState === "unavailable" && (
                <p className="px-4 py-2.5 text-xs text-text-secondary bg-surface-secondary/40 border-b border-border">
                  Individual broadcast read state is unavailable; broadcasts remain unread until the database upgrade is enabled.
                </p>
              )}
              {loading && (
                <p className="flex items-center gap-2 px-4 py-4 text-sm text-text-secondary">
                  <Loader2 size={14} className="animate-spin" /> Loading…
                </p>
              )}
              {!loading && error && <p className="px-4 py-4 text-sm text-danger">{error}</p>}
              {!loading && !error && items.length === 0 && (
                <p className="px-4 py-6 text-sm text-text-secondary text-center">
                  Nothing needs your attention.
                </p>
              )}
              {!loading &&
                !error &&
                items.map((item) => (
                  <div
                    key={item.id}
                    className={`px-4 py-3.5 border-b border-border last:border-b-0 ${
                      item.isRead ? "bg-surface" : "bg-primary-50/50"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-1.5 h-2 w-2 rounded-full shrink-0 ${
                          TYPE_DOT[item.type] ?? TYPE_DOT.SYSTEM
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-snug text-text-primary break-words">
                          {item.title}
                        </p>
                        <p className="text-xs leading-relaxed text-text-secondary mt-1 break-words">
                          {item.message}
                        </p>
                        <p className="text-[11px] text-text-secondary mt-1.5">
                          {relativeTime(item.createdAt)}
                        </p>
                      </div>
                      {!item.isRead && (
                        <button
                          type="button"
                          onClick={() => void markRead({ id: item.id })}
                          disabled={marking || (item.isBroadcast && broadcastReadState === "unavailable")}
                          className="shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium text-primary-600 hover:bg-primary-50 hover:text-primary-700 disabled:opacity-50"
                          title="Mark as read"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        );

        if (isMobile && typeof document !== "undefined") {
          return createPortal(
            <>
              <div
                aria-hidden="true"
                onClick={() => setOpen(false)}
                className="fixed inset-0 z-[55] bg-navy/30 backdrop-blur-[1px]"
              />
              {panel}
            </>,
            document.body
          );
        }
        return panel;
      })()}
    </div>
  );
}
