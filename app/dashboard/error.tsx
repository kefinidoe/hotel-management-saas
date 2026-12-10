"use client";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isConnectionIssue = /reach database server|P1017|P1001|ETIMEDOUT|ECONNRESET/i.test(
    error.message
  );

  return (
    <div
      role="alert"
      className="card mx-auto flex max-w-xl flex-col items-center justify-center px-6 py-16 text-center sm:py-20"
    >
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-danger-bg text-danger ring-8 ring-danger-bg/40">
        <span className="text-xl font-bold" aria-hidden="true">!</span>
      </div>
      <h2 className="text-lg font-semibold text-navy">
        {isConnectionIssue ? "Connection hiccup" : "Something went wrong"}
      </h2>
      <p className="text-sm text-text-secondary mt-1.5 max-w-sm">
        {isConnectionIssue
          ? "Could not reach the database for a moment — this usually clears up on its own if the connection is unstable."
          : "This page ran into an unexpected error."}
      </p>
      <button type="button" onClick={() => reset()} className="btn-primary mt-5">
        Try again
      </button>
    </div>
  );
}
