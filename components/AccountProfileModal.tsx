"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, X } from "lucide-react";

type ProfileMembership = {
  id: string;
  role: string;
  department: string | null;
  status: string;
  hotel: {
    id: string;
    name: string;
    slug: string;
    currency: string;
  };
};

type AccountProfile = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  platformRole: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  memberships: ProfileMembership[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isProfileResponse(value: unknown): value is AccountProfile {
  if (!isObject(value)) return false;
  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    typeof value.email !== "string" ||
    !(value.phone === null || typeof value.phone === "string") ||
    !(value.platformRole === null || typeof value.platformRole === "string") ||
    !(value.lastLoginAt === null || typeof value.lastLoginAt === "string") ||
    typeof value.createdAt !== "string" ||
    !Array.isArray(value.memberships)
  ) {
    return false;
  }
  return value.memberships.every(
    (m) =>
      isObject(m) &&
      typeof m.id === "string" &&
      typeof m.role === "string" &&
      (m.department === null || typeof m.department === "string") &&
      typeof m.status === "string" &&
      isObject(m.hotel) &&
      typeof m.hotel.id === "string" &&
      typeof m.hotel.name === "string" &&
      typeof m.hotel.slug === "string" &&
      typeof m.hotel.currency === "string"
  );
}

function formatRoleLabel(role: string): string {
  return role
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Not recorded";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Not recorded";
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateOnly(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Not recorded";
  return parsed.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function AccountProfileModal({
  activeHotelId,
  onClose,
  onOpenChangePassword,
}: {
  activeHotelId: string;
  onClose: () => void;
  onOpenChangePassword: () => void;
}) {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const loadProfile = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/profile", { cache: "no-store" });
      const data: unknown = await res.json().catch(() => null);
      if (seq !== requestSeq.current) return;
      if (!res.ok) {
        const message =
          isObject(data) && typeof data.error === "string"
            ? data.error
            : "Could not load your account details.";
        setLoadError(message);
        return;
      }
      if (!isProfileResponse(data)) {
        setLoadError("The server returned an unexpected account response.");
        return;
      }
      setProfile(data);
      setName(data.name);
      setPhone(data.phone ?? "");
    } catch {
      if (seq === requestSeq.current) {
        setLoadError("Could not reach the account service. Please try again.");
      }
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfile();
    return () => {
      requestSeq.current += 1;
    };
  }, [loadProfile]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) {
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || saving) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setSaveError("Full name must be at least 2 characters.");
      setSaveSuccess(null);
      return;
    }
    if (trimmedName.length > 100) {
      setSaveError("Full name must be 100 characters or fewer.");
      setSaveSuccess(null);
      return;
    }
    const trimmedPhone = phone.trim();
    if (trimmedPhone.length > 100) {
      setSaveError("Phone number must be 100 characters or fewer.");
      setSaveSuccess(null);
      return;
    }

    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          phone: trimmedPhone.length > 0 ? trimmedPhone : null,
        }),
      });
      const data: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const message =
          isObject(data) && typeof data.error === "string"
            ? data.error
            : "Could not save your profile changes.";
        setSaveError(message);
        return;
      }
      if (!isProfileResponse(data)) {
        setSaveError("The server returned an unexpected profile response.");
        return;
      }
      setProfile(data);
      setName(data.name);
      setPhone(data.phone ?? "");
      setSaveSuccess("Your profile details have been updated.");
    } catch {
      setSaveError("Could not reach the account service. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-navy/45 p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-profile-title"
        className="card max-h-[90vh] w-full max-w-lg overflow-y-auto"
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 id="account-profile-title">My Account</h2>
            {profile && (
              <p className="mt-0.5 text-xs text-text-secondary">
                {profile.email}
                {profile.platformRole ? ` · ${formatRoleLabel(profile.platformRole)}` : ""}
                {" · "}Member since {formatDateOnly(profile.createdAt)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close account profile modal"
            className="rounded-lg p-1 text-text-secondary hover:bg-surface-secondary hover:text-text-primary disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {loading && (
          <p role="status" className="py-6 text-center text-sm text-text-secondary">
            Loading your account…
          </p>
        )}

        {!loading && loadError && (
          <div className="space-y-4">
            <p
              role="alert"
              className="rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
            >
              {loadError}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="btn-secondary whitespace-nowrap">
                Close
              </button>
              <button
                type="button"
                onClick={() => void loadProfile()}
                className="btn-primary whitespace-nowrap"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {!loading && !loadError && profile && (
          <div className="space-y-5">
            <form onSubmit={handleSubmit} noValidate className="space-y-3">
              {saveError && (
                <p
                  role="alert"
                  className="rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
                >
                  {saveError}
                </p>
              )}
              {saveSuccess && (
                <p
                  role="status"
                  className="rounded-control border border-success/20 bg-success/5 px-3 py-2 text-sm text-success"
                >
                  {saveSuccess}
                </p>
              )}

              <div>
                <label htmlFor="account-full-name" className="text-xs font-medium text-text-secondary">
                  Full Name
                </label>
                <input
                  id="account-full-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={100}
                  disabled={saving}
                  className="mt-1 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                />
              </div>

              <div>
                <label htmlFor="account-phone" className="text-xs font-medium text-text-secondary">
                  Phone Number
                </label>
                <input
                  id="account-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  maxLength={100}
                  disabled={saving}
                  placeholder="+254 700 000 000"
                  className="mt-1 w-full rounded-control border border-border bg-surface px-3 py-2 text-sm text-text-primary focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-500/20"
                />
              </div>

              <div>
                <label htmlFor="account-email" className="text-xs font-medium text-text-secondary">
                  Email Address
                </label>
                <input
                  id="account-email"
                  type="email"
                  value={profile.email}
                  readOnly
                  disabled
                  className="mt-1 w-full rounded-control border border-border bg-surface-secondary/50 px-3 py-2 text-sm text-text-secondary"
                />
                <p className="mt-1 text-xs text-text-muted">
                  Signed-in login identifier. Ask a property administrator if this email needs to change.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={onOpenChangePassword}
                  disabled={saving}
                  className="btn-secondary text-xs whitespace-nowrap"
                >
                  <KeyRound size={14} aria-hidden="true" /> Change Password
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={saving}
                    className="btn-secondary whitespace-nowrap"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="btn-primary whitespace-nowrap"
                  >
                    {saving ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </div>
            </form>

            <div className="border-t border-border pt-4">
              <div className="mb-2 flex items-center justify-between text-xs">
                <h3 className="font-semibold text-navy">Property Memberships</h3>
                <span className="text-text-muted tabular-nums">
                  Last sign-in: {formatTimestamp(profile.lastLoginAt)}
                </span>
              </div>
              {profile.memberships.length === 0 ? (
                <p className="text-xs text-text-secondary">No active property memberships.</p>
              ) : (
                <div className="divide-y divide-border rounded-control border border-border">
                  {profile.memberships.map((membership) => (
                    <div
                      key={membership.id}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-text-primary">
                          {membership.hotel.name}
                          {membership.hotel.id === activeHotelId ? " · Current" : ""}
                        </p>
                        <p className="mt-0.5 text-text-secondary">
                          {formatRoleLabel(membership.role)}
                          {membership.department ? ` · ${membership.department}` : ""}
                          {` · ${membership.hotel.currency}`}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-text-muted">
                        /{membership.hotel.slug}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
