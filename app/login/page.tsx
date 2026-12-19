"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import ImarishaLodgeBrand from "@/components/ImarishaLodgeBrand";
import { PRODUCT_NAME } from "@/lib/brand";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error");
    if (err === "DATABASE_UNAVAILABLE") {
      setError("Sign-in and dashboard features are unavailable in offline preview because no database is configured.");
    } else if (err === "MembershipSuspended") {
      setError("Your workspace access has been suspended. Please contact your property administrator.");
    }
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
      });

      if (result?.error) {
        setError(
          result.error === "Configuration" || result.error === "DATABASE_UNAVAILABLE"
            ? "Sign-in is unavailable because the database is not configured."
            : "Incorrect email or password. Please try again."
        );
        return;
      }
      router.push("/access");
      router.refresh();
    } catch {
      setError("Could not reach the sign-in service. Please try again when it is available.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-4 sm:p-8">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-[28px] border border-border bg-white shadow-popover lg:min-h-[600px] lg:grid-cols-2">
        <div className="relative hidden min-h-[600px] flex-col justify-end overflow-hidden bg-navy p-10 text-white lg:flex" style={{ backgroundImage: "linear-gradient(180deg, rgba(11,2,68,.18) 15%, rgba(11,2,68,.94) 100%), url('/images/hospitality-interior.jpg')", backgroundSize: "cover", backgroundPosition: "center" }}>
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.22em] text-accent-300">Hospitality, connected</p>
          <h2 className="max-w-md text-4xl font-semibold leading-tight tracking-tight text-white [text-wrap:balance]">A better day starts at your front desk.</h2>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/80">A thoughtful workspace for the people who make every stay memorable.</p>
        </div>
      <div className="flex w-full flex-col justify-center px-6 py-10 sm:px-12 lg:px-16">
        <div className="mb-6 flex justify-center">
          <ImarishaLodgeBrand />
        </div>
        <h1 className="mb-1 text-center">Welcome back</h1>
        <p className="text-text-secondary text-sm mb-6 text-center">
          Sign in to your hotel management workspace.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-text-primary mb-1.5">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-control border border-border px-3 py-2.5 text-sm
                         focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="you@hotel.com"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-sm font-medium text-text-primary">
                Password
              </label>
              <Link href="/forgot-password" className="text-xs font-medium text-primary-700 hover:underline">
                Forgot password?
              </Link>
            </div>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-control border border-border px-3 py-2.5 text-sm
                         focus:outline-none focus:ring-2 focus:ring-primary-500 focus:border-transparent"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <p className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2">
              {error}
            </p>
          )}

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? "Signing in..." : "Sign in"}
          </button>
        </form>

        <div className="mt-6 space-y-2 text-center text-xs text-text-secondary border-t border-border pt-4">
          <p>
            New to {PRODUCT_NAME}?{" "}
            <Link href="/register" className="text-primary-700 hover:underline font-medium">
              Create your hotel account.
            </Link>
          </p>
          <p className="text-text-muted">
            <Link href="/terms" className="hover:underline">Terms of Service</Link>{" · "}
            <Link href="/privacy" className="hover:underline">Privacy Policy</Link>
          </p>
        </div>
      </div>
      </div>
    </main>
  );
}
