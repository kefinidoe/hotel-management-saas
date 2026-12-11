"use client";

import { useState } from "react";
import { X } from "lucide-react";

export default function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("The two new passwords don't match.");
      return;
    }
    if (newPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/profile/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not change your password.");
        return;
      }
      setDone(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setError("Could not reach the password service. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/30 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        className="card max-h-[90vh] w-full max-w-sm overflow-y-auto"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 id="change-password-title">Change Password</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close password modal"
            className="text-text-secondary hover:text-text-primary"
          >
            <X size={18} />
          </button>
        </div>

        {done ? (
          <div className="space-y-4">
            <p
              role="status"
              className="rounded-control border border-success/20 bg-success/5 px-3 py-2 text-sm text-success"
            >
              Your password has been changed. Use the new one next time you sign in.
            </p>
            <p className="text-xs text-text-secondary">
              For your security, any other active browser sessions signed in with your old password
              are now automatically signed out.
            </p>
            <button type="button" onClick={onClose} className="btn-primary w-full whitespace-nowrap">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            {error && (
              <p
                role="alert"
                className="rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
              >
                {error}
              </p>
            )}
            <div>
              <label htmlFor="change-current-password" className="text-xs text-text-secondary">
                Current Password
              </label>
              <input
                id="change-current-password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full rounded-control border border-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="change-new-password" className="text-xs text-text-secondary">
                New Password
              </label>
              <input
                id="change-new-password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                className="w-full rounded-control border border-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="change-confirm-password" className="text-xs text-text-secondary">
                Confirm New Password
              </label>
              <input
                id="change-confirm-password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full rounded-control border border-border px-3 py-2 text-sm"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary flex-1 whitespace-nowrap"
              >
                Cancel
              </button>
              <button type="submit" disabled={loading} className="btn-primary flex-1 whitespace-nowrap">
                {loading ? "Saving..." : "Change Password"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
