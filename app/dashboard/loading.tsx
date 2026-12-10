export default function DashboardLoading() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading page</span>
      <div className="h-28 animate-pulse rounded-card bg-navy/10" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item} className="card h-32 animate-pulse bg-surface/90">
            <div className="h-3 w-24 rounded bg-surface-secondary" />
            <div className="mt-5 h-7 w-20 rounded bg-surface-secondary" />
          </div>
        ))}
      </div>
      <div className="card h-64 animate-pulse bg-surface/90" />
    </div>
  );
}
