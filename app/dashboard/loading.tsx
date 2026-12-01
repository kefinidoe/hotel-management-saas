export default function DashboardLoading() {
  return (
    <div role="status" aria-live="polite" className="space-y-6">
      <span className="sr-only">Loading page</span>
      <div className="h-8 w-48 animate-pulse rounded-lg bg-[#DFE8E5]" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((item) => <div key={item} className="card h-32 animate-pulse bg-white/80"><div className="h-3 w-24 rounded bg-[#DFE8E5]" /><div className="mt-5 h-7 w-20 rounded bg-[#DFE8E5]" /></div>)}
      </div>
      <div className="card h-64 animate-pulse bg-white/80" />
    </div>
  );
}
