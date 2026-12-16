"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";
import { PRODUCT_NAME } from "@/lib/brand";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { Building2, Plus, LogOut, ArrowRight, ShieldCheck } from "lucide-react";

type MembershipItem = {
  id: string;
  hotelId: string;
  hotelName: string;
  hotelSlug: string;
  role: string;
  status: string;
};

type InvitationItem = {
  id: string;
  hotelId: string;
  hotelName: string;
  hotelSlug: string;
  role: string;
  invitedAt: string;
  invitationVersion: string;
};

type SavedDecision = { actorId: string; hotelId: string; id: string; action: "accept" | "decline"; version: string; key: string };
function readDecision(actorId: string): SavedDecision | null {
  const raw = localStorage.getItem(`hms:invitation-decision:v1:${encodeURIComponent(actorId)}`);
  if (raw === null) return null;
  let row: SavedDecision;
  try { row = JSON.parse(raw); } catch { throw new Error("Saved invitation recovery is unreadable. Independently reconcile it before deciding another invitation."); }
  if (!row || row.actorId !== actorId || typeof row.hotelId !== "string" || !row.hotelId || typeof row.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(row.id) || !["accept", "decline"].includes(row.action) || typeof row.version !== "string" || !row.version.trim() || row.version.length > 128 || typeof row.key !== "string" || row.key.length < 4 || row.key.length > 128) throw new Error("Saved invitation recovery is invalid. Independently reconcile it before deciding another invitation.");
  return row;
}

export default function SelectHotelPage() {
  const router = useRouter();
  const [actorId, setActorId] = useState<string | null>(null);
  const [platformRole, setPlatformRole] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState<SavedDecision | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<MembershipItem[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [snapshotAvailable, setSnapshotAvailable] = useState(false);
  const requestVersion = useRef(0);
  const resolving = useRef(false);

  const loadMemberships = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setSnapshotAvailable(false);
    try {
      const res = await fetch("/api/auth/memberships", { cache: "no-store" });
      if (res.status === 401) { router.push("/login"); return; }
      if (!res.ok) throw new Error("Snapshot unavailable");
      const data = await res.json();
      const validRow = (row: any) => row && typeof row.id === "string" && typeof row.hotelId === "string" &&
        typeof row.hotelName === "string" && typeof row.hotelSlug === "string" && typeof row.role === "string";
      if (typeof data.actorId !== "string" || !data.actorId.trim() || !Array.isArray(data.memberships) || !Array.isArray(data.pendingInvitations) ||
          !data.memberships.every((row: any) => validRow(row) && row.status === "ACTIVE") ||
          !data.pendingInvitations.every((row: any) => validRow(row) && typeof row.invitedAt === "string" && typeof row.invitationVersion === "string" && row.invitationVersion.length > 0)) throw new Error("Invalid snapshot");
      if (version !== requestVersion.current) return;
      setActorId(data.actorId);
      setPlatformRole(["PLATFORM_SUPER_ADMIN", "PLATFORM_SUPPORT", "PLATFORM_BILLING"].includes(data.platformRole) ? data.platformRole : null);
      try { setPendingDecision(readDecision(data.actorId)); setRecoveryError(null); }
      catch (e) { setPendingDecision(null); setRecoveryError(e instanceof Error ? e.message : "Invitation recovery unavailable."); }
      setMemberships(data.memberships); setInvitations(data.pendingInvitations);
      setSnapshotAvailable(true); setError(null);
    } catch {
      if (version === requestVersion.current) setError("Could not load your hotel workspaces. Retry before making a selection.");
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const versionRef = requestVersion;
    void loadMemberships();
    return () => { versionRef.current++; };
  }, [loadMemberships]);

  useEffect(() => {
    if (!actorId) return;
    const update = (event: StorageEvent) => {
      if (event.key !== null && event.key !== `hms:invitation-decision:v1:${encodeURIComponent(actorId)}`) return;
      try { setPendingDecision(readDecision(actorId)); setRecoveryError(null); }
      catch (e) { setRecoveryError(e instanceof Error ? e.message : "Invitation recovery unavailable."); }
    };
    window.addEventListener("storage", update); return () => window.removeEventListener("storage", update);
  }, [actorId]);

  async function withDecisionLock<T>(actor: string, work: () => Promise<T>): Promise<T> {
    if (!navigator.locks) throw new Error("This browser cannot coordinate invitation recovery across tabs; no request was sent.");
    return navigator.locks.request(`hms:invitation-decision:${actor}`, { mode: "exclusive", ifAvailable: true }, async lock => {
      if (!lock) throw new Error("Another tab is resolving an invitation; no request was sent.");
      return work();
    });
  }

  async function sendDecision(attempt: SavedDecision) {
    const res = await fetch(`/api/auth/invitations/${encodeURIComponent(attempt.id)}`, { method: "POST", headers: {
      "Content-Type": "application/json", "Idempotency-Key": attempt.key, "X-Expected-Invitation-Id": attempt.version,
      "X-Expected-Actor-Id": attempt.actorId, "X-Expected-Hotel-Id": attempt.hotelId,
    }, body: JSON.stringify({ action: attempt.action }) });
    const data = await res.json();
    if (!res.ok || data.ok !== true || data.invitationId !== attempt.id || data.decision !== (attempt.action === "accept" ? "accepted" : "declined") ||
        (attempt.action === "accept" && (data.membership?.id !== attempt.id || data.membership?.hotelId !== attempt.hotelId || data.membership?.status !== "ACTIVE"))) throw new Error("The decision could not be confirmed. The saved attempt is preserved; retry or independently verify it.");
    const storageKey = `hms:invitation-decision:v1:${encodeURIComponent(attempt.actorId)}`;
    localStorage.removeItem(storageKey);
    if (localStorage.getItem(storageKey) !== null) throw new Error("The confirmed decision could not be cleared from this device.");
    setPendingDecision(null);
  }

  async function resolveInvitation(invitation: InvitationItem, action: "accept" | "decline") {
    if (resolving.current || !snapshotAvailable || !actorId || recoveryError) return;
    resolving.current = true; setError(null); setResolvingId(invitation.id);
    try {
      await withDecisionLock(actorId, async () => {
        if (readDecision(actorId)) throw new Error("An earlier invitation decision is unresolved. Use the recovery panel first.");
        const attempt: SavedDecision = { actorId, hotelId: invitation.hotelId, id: invitation.id, action, version: invitation.invitationVersion, key: crypto.randomUUID() };
        const storageKey = `hms:invitation-decision:v1:${encodeURIComponent(actorId)}`;
        localStorage.setItem(storageKey, JSON.stringify(attempt));
        if (localStorage.getItem(storageKey) !== JSON.stringify(attempt)) throw new Error("The request could not be saved; no decision was sent.");
        setPendingDecision(attempt); await sendDecision(attempt);
      });
      await loadMemberships();
    } catch (e) { setSnapshotAvailable(false); setError(e instanceof Error ? e.message : "Invitation decision could not be confirmed."); }
    finally { resolving.current = false; setResolvingId(null); }
  }

  async function retryDecision() {
    if (!actorId || resolving.current) return;
    resolving.current = true; setResolvingId(pendingDecision?.id ?? null); setError(null);
    try { await withDecisionLock(actorId, async () => { const attempt = readDecision(actorId); if (!attempt) throw new Error("Saved attempt is unavailable."); await sendDecision(attempt); }); await loadMemberships(); }
    catch (e) { setError(e instanceof Error ? e.message : "Recovery failed; the attempt is preserved."); }
    finally { resolving.current = false; setResolvingId(null); }
  }

  async function clearDecision() {
    if (!actorId || resolving.current || !window.confirm("Only clear this after independently verifying the invitation decision in the original account and hotel. Clear this device's saved attempt?")) return;
    try { await withDecisionLock(actorId, async () => { localStorage.removeItem(`hms:invitation-decision:v1:${encodeURIComponent(actorId)}`); if (readDecision(actorId)) throw new Error("Could not clear saved attempt."); setPendingDecision(null); setRecoveryError(null); }); await loadMemberships(); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not clear saved attempt."); }
  }

  async function handleSelect(hotelId: string) {
    if (!actorId || !snapshotAvailable || resolving.current || switchingId) return;
    setError(null);
    setSwitchingId(hotelId);
    try {
      const res = await fetch("/api/auth/switch-hotel", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Expected-Actor-Id": actorId },
        body: JSON.stringify({ hotelId }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 || res.status === 401 || res.status >= 500) setSnapshotAvailable(false);
        setError(data.message || data.error || "Could not switch to hotel workspace.");
        setSwitchingId(null);
        return;
      }

      if (data.ok !== true || data.activeHotel?.id !== hotelId) throw new Error("Invalid workspace response");
      router.push("/dashboard");
      router.refresh();
    } catch {
      setSnapshotAvailable(false);
      setError("Workspace selection could not be confirmed. Reload the list and verify the active workspace.");
      setSwitchingId(null);
    }
  }

  return (
    <main className="min-h-screen bg-bg flex items-center justify-center p-4">
      <div className="card w-full max-w-lg shadow-lg border border-border">
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-border">
          <div className="flex items-center gap-3">
            <ImarishaLodgeBrand iconOnly iconClassName="h-10 w-10 rounded-lg" />
            <div>
              <h1 className="text-xl font-bold text-text-primary">Choose where to work</h1>
              <p className="text-text-secondary text-xs">
                Choose a hotel workspace or platform administration if available.
              </p>
            </div>
          </div>
          <button
            onClick={() => signOut({ callbackUrl: "/login" })}
            aria-label="Sign out"
            title="Sign out"
            className="text-text-muted hover:text-danger p-1 rounded-md"
          >
            <LogOut size={18} />
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded-control bg-danger/10 border border-danger/20 text-danger text-sm">
            {error}
          </div>
        )}

        {(pendingDecision || recoveryError) && <div role="alert" className="mb-4 p-3 border border-warning rounded-control text-sm">
          <p>{recoveryError ?? `Unresolved invitation decision for hotel ${pendingDecision?.hotelId}. Verify it before deciding another invitation.`}</p>
          {pendingDecision && <><p className="text-xs">Invitation: {pendingDecision.id} · decision: {pendingDecision.action}</p><button type="button" disabled={!!resolvingId} onClick={() => void retryDecision()} className="btn-primary mr-2">Retry saved decision</button></>}
          <button type="button" disabled={!!resolvingId} onClick={() => void clearDecision()} className="btn-secondary">Mark independently reconciled</button>
        </div>}

        {!loading && !snapshotAvailable && <button type="button" onClick={() => void loadMemberships()} className="btn-secondary mb-4">Retry workspace list</button>}

        {!loading && snapshotAvailable && platformRole && (
          <section aria-labelledby="platform-access-heading" className="mb-5">
            <h2 id="platform-access-heading" className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">Platform access</h2>
            <Link href="/platform" className="group flex items-center justify-between gap-4 rounded-xl border border-primary-200 bg-primary-50/60 p-4 transition hover:border-primary-500 hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500">
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-100 text-primary-700"><ShieldCheck size={20} /></span>
                <span><span className="block text-sm font-semibold text-text-primary">Platform Administration</span><span className="mt-1 block text-xs text-text-secondary">Manage the {PRODUCT_NAME} platform · {platformRole.replace("PLATFORM_", "").replace(/_/g, " ").toLowerCase()}</span></span>
              </span>
              <ArrowRight size={18} className="shrink-0 text-primary-700" aria-hidden="true" />
            </Link>
          </section>
        )}

        {!loading && snapshotAvailable && invitations.length > 0 && (
          <div className="mb-5 space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">
              Pending invitations
            </h2>
            {invitations.map((invitation) => (
              <div
                key={invitation.id}
                className="p-3 rounded-lg border border-primary-200 bg-primary-50/60"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-text-primary">{invitation.hotelName}</p>
                    <p className="text-xs text-text-secondary">
                      Invited as {invitation.role.replace("_", " ").toLowerCase()} · you will only
                      get access if you accept
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => resolveInvitation(invitation, "accept")}
                      disabled={resolvingId !== null || switchingId !== null || !!pendingDecision || !!recoveryError}
                      className="btn-primary text-xs font-semibold px-3 py-1.5 disabled:opacity-60"
                    >
                      Accept
                    </button>
                    <button
                      onClick={() => resolveInvitation(invitation, "decline")}
                      disabled={resolvingId !== null || switchingId !== null || !!pendingDecision || !!recoveryError}
                      className="text-xs font-semibold px-3 py-1.5 rounded-control border border-border text-text-secondary disabled:opacity-60"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-sm text-text-secondary">
            Loading your hotel workspaces...
          </div>
        ) : !snapshotAvailable ? null : memberships.length === 0 ? (
          <div className="py-6 text-center">
            <Building2 size={36} className="mx-auto text-text-muted mb-2 opacity-60" />
            <p className="text-sm font-medium text-text-primary">No Active Workspaces Found</p>
            <p className="text-xs text-text-secondary mt-1 max-w-xs mx-auto">
              You are not currently a member of any operational hotel. You can set up a hotel workspace if needed.
            </p>
            <Link
              href="/onboarding"
              className="btn-primary inline-flex items-center gap-2 mt-4 text-xs font-semibold"
            >
              <Plus size={16} /> Set Up New Hotel
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {memberships.map((m) => (
              <div
                key={m.id}
                className={`p-4 rounded-xl border border-border bg-surface hover:border-primary-400 hover:shadow-md transition-all flex flex-wrap gap-3 items-center justify-between group ${
                  switchingId === m.hotelId ? "opacity-60 pointer-events-none" : ""
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-lg bg-primary-50 text-primary-700 flex items-center justify-center font-bold text-base">
                    {m.hotelName.charAt(0).toUpperCase()}
                  </div>
                  <div>
                    <h3 className="font-semibold text-sm text-text-primary group-hover:text-primary-700 transition-colors">
                      {m.hotelName}
                    </h3>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-text-muted font-mono">@{m.hotelSlug}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-primary-100/70 text-primary-800 font-medium">
                        <ShieldCheck size={11} /> {m.role.replace("_", " ")}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSelect(m.hotelId)}
                    disabled={switchingId !== null || resolvingId !== null}
                    className="btn-secondary text-xs px-3 py-1.5 rounded-lg group-hover:bg-primary-600 group-hover:text-white group-hover:border-primary-600 transition-all flex items-center gap-1"
                  >
                    {switchingId === m.hotelId ? "Loading..." : "Enter"}
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            ))}

            <div className="pt-3 border-t border-border flex items-center justify-between">
              <span className="text-xs text-text-muted">Need to onboard another property?</span>
              <Link
                href="/onboarding"
                className="text-xs font-medium text-primary-700 hover:underline inline-flex items-center gap-1"
              >
                <Plus size={14} /> New Hotel Workspace
              </Link>
            </div>

          </div>
        )}
      </div>
    </main>
  );
}
