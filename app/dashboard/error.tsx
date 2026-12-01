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
    <div role="alert" className="card mx-auto flex max-w-xl flex-col items-center justify-center px-6 py-16 text-center sm:py-20">
      <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-danger/10 ring-8 ring-danger/5">
        <span className="text-danger text-xl font-semibold">!</span>
      </div>
      <h2 className="text-lg font-semibold">
        {isConnectionIssue ? "Connection hiccup" : "Something went wrong"}
      </h2>
      <p className="text-sm text-text-secondary mt-1 max-w-sm">
        {isConnectionIssue
          ? "Couldn't reach the database for a moment — this usually clears up on its own if the connection is unstable."
          : "This page ran into an unexpected error."}
      </p>
      <button onClick={() => reset()} className="btn-primary mt-5">
        Try again
      </button>
    </div>
  );
}