"use client";

import { useState } from "react";
import Link from "next/link";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";
import { PRODUCT_NAME } from "@/lib/brand";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(
          (data && typeof data.message === "string" && data.message) ||
            (data && typeof data.error === "string" && data.error) ||
            "Could not process password reset request."
        );
        return;
      }
      setMessage(
        (data && typeof data.message === "string" && data.message) ||
          "If an active account matches that email address, a password reset link has been sent."
      );
    } catch {
      setError("Could not reach the recovery service. Please try again.");
    } finally {
      setLoading(false);
    }
  }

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
            Account recovery
          </p>
          <h2 className="max-w-md text-4xl font-semibold leading-tight tracking-tight text-white [text-wrap:balance]">
            Regain access to your property workspace safely.
          </h2>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/80">
            Reset links expire after 15 minutes and invalidate existing active sessions as soon as a new password is saved.
          </p>
        </div>

        <div className="flex w-full flex-col justify-center px-6 py-10 sm:px-12 lg:px-16">
          <div className="mb-6 flex justify-center">
            <ImarishaLodgeBrand />
          </div>

          <h1 className="mb-1 text-center">Reset your password</h1>
          <p className="mb-6 text-center text-sm text-text-secondary">
            Enter your work email and we&apos;ll send you a one-time recovery link.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="forgot-email"
                className="mb-1.5 block text-sm font-medium text-text-primary"
              >
                Work Email
              </label>
              <input
                id="forgot-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-control border border-border px-3 py-2.5 text-sm focus:border-transparent focus:outline-none focus:ring-2 focus:ring-primary-500"
                placeholder="you@hotel.com"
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

            {message && (
              <p
                role="status"
                className="rounded-control border border-success/20 bg-success/5 px-3 py-2 text-sm text-success"
              >
                {message}
              </p>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? "Sending reset link..." : "Send Reset Link"}
            </button>
          </form>

          <div className="mt-6 space-y-2 border-t border-border pt-4 text-center text-xs text-text-secondary">
            <p>
              Remembered your password?{" "}
              <Link href="/login" className="font-medium text-primary-700 hover:underline">
                Back to sign in
              </Link>
            </p>
            <p className="text-text-muted">
              {PRODUCT_NAME} ·{" "}
              <Link href="/terms" className="hover:underline">
                Terms
              </Link>{" "}
              ·{" "}
              <Link href="/privacy" className="hover:underline">
                Privacy
              </Link>
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
