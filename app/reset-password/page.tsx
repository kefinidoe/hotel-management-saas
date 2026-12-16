"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";

  const [checking, setChecking] = useState(Boolean(token));
  const [tokenValid, setTokenValid] = useState<boolean>(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!token) {
      setChecking(false);
      setTokenValid(false);
      return;
    }

    setChecking(true);
    fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!active) return;
        if (!res.ok && data?.error === "DATABASE_UNAVAILABLE") {
          setError(data.message || "Password reset is unavailable while the database is offline.");
          setTokenValid(false);
          return;
        }
        setTokenValid(Boolean(data?.valid));
      })
      .catch(() => {
        if (!active) return;
        setTokenValid(false);
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(
          (data && typeof data.error === "string" && data.error) ||
            "Could not reset password."
        );
        return;
      }
      setSuccess(
        (data && typeof data.message === "string" && data.message) ||
          "Your password has been updated. You can now sign in."
      );
      setNewPassword("");
      setConfirmPassword("");
    } catch {
      setError("Could not reach the password reset service. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex w-full flex-col justify-center px-6 py-10 sm:px-12 lg:px-16">
      <div className="mb-6 flex justify-center">
        <ImarishaLodgeBrand />
      </div>

      <h1 className="mb-1 text-center">Choose a new password</h1>
      <p className="mb-6 text-center text-sm text-text-secondary">
        For security, updating your password signs out any previously active sessions.
      </p>

      {checking && (
        <p role="status" className="text-center text-sm text-text-secondary">
          Verifying recovery link…
        </p>
      )}

      {!checking && !success && (!token || !tokenValid) && (
        <div className="space-y-4">
          <p
            role="alert"
            className="rounded-control border border-danger/20 bg-danger/5 px-3 py-2.5 text-sm text-danger"
          >
            {error || "This password reset link is invalid, expired, or has already been used."}
          </p>
          <Link href="/forgot-password" className="btn-primary block w-full text-center">
            Request a New Reset Link
          </Link>
        </div>
      )}

      {!checking && token && tokenValid && !success && (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="reset-new-password"
              className="mb-1.5 block text-sm font-medium text-text-primary"
            >
              New Password
            </label>
            <input
              id="reset-new-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-control border border-border px-3 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="At least 8 characters"
            />
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="mb-1.5 block text-sm font-medium text-text-primary"
            >
              Confirm New Password
            </label>
            <input
              id="reset-confirm-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-control border border-border px-3 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Confirm new password"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-control border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
            >
              {error}
            </p>
          )}

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? "Updating password..." : "Update Password"}
          </button>
        </form>
      )}

      {success && (
        <div className="space-y-4">
          <p
            role="status"
            className="rounded-control border border-success/20 bg-success/5 px-3 py-2.5 text-sm text-success"
          >
            {success}
          </p>
          <Link href="/login" className="btn-primary block w-full text-center">
            Sign in with New Password
          </Link>
        </div>
      )}

      <div className="mt-6 border-t border-border pt-4 text-center text-xs text-text-secondary">
        <Link href="/login" className="font-medium text-primary-700 hover:underline">
          Back to sign in
        </Link>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-4 sm:p-8">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-border bg-white shadow-popover lg:min-h-[600px] lg:grid-cols-2">
        <div
          className="relative hidden min-h-[600px] flex-col justify-end overflow-hidden bg-navy p-10 text-white lg:flex"
          style={{
            backgroundImage:
              "linear-gradient(180deg, rgba(11,2,68,.18) 15%, rgba(11,2,68,.94) 100%), url('/images/hospitality-interior.jpg')",
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        >
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.22em] text-accent-300">
            Account security
          </p>
          <h2 className="max-w-md text-4xl font-semibold leading-tight tracking-tight text-white [text-wrap:balance]">
            Set a strong password for your hotel team access.
          </h2>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/80">
            Once updated, this recovery link is permanently retired and all older browser sessions are signed out automatically.
          </p>
        </div>

        <Suspense
          fallback={
            <div className="flex items-center justify-center p-10 text-sm text-text-secondary">
              Loading recovery form…
            </div>
          }
        >
          <ResetPasswordForm />
        </Suspense>
      </div>
    </main>
  );
}
