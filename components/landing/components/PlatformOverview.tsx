import { useState } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { platformClusters } from '../data/imarishaContent';

export function PlatformOverview() {
  const [selectedId, setSelectedId] = useState<string>(platformClusters[0].id);
  const [mobileOpenId, setMobileOpenId] = useState<string | null>(platformClusters[0].id);
  const selectedCluster =
    platformClusters.find((cluster) => cluster.id === selectedId) ?? platformClusters[0];

  function handleSelectCluster(clusterId: string, buttonEl: HTMLButtonElement) {
    setSelectedId(clusterId);
    if (window.innerWidth < 1024) {
      const willOpen = mobileOpenId !== clusterId;
      setMobileOpenId(willOpen ? clusterId : null);
      if (willOpen) {
        requestAnimationFrame(() => {
          buttonEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    } else {
      setMobileOpenId(clusterId);
    }
  }

  return (
    <section
      id="product"
      aria-labelledby="platform-overview-heading"
      className="scroll-mt-20 border-b border-white/10 bg-[#14263D] py-16 text-white sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-wide text-[#8DDED2]">
            Platform overview
          </p>
          <h2
            id="platform-overview-heading"
            className="mt-2 font-sans text-2xl font-bold tracking-tight text-white [text-wrap:balance] sm:text-3xl lg:text-4xl"
          >
            Six operational areas unified inside{' '}
            <em className="font-display italic font-medium text-[#D7BA83]">
              one hotel-scoped system.
            </em>
          </h2>
          <p className="mt-3 text-base leading-relaxed text-white/75">
            Rather than keeping reservations, housekeeping, dining orders, and financial records in
            disconnected tools, Imarisha Lodge System structures every department under one property
            workspace.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:col-span-7">
            {platformClusters.map((cluster) => {
              const isDesktopSelected = cluster.id === selectedCluster.id;
              const isMobileExpanded = cluster.id === mobileOpenId;
              return (
                <div
                  key={cluster.id}
                  className={`flex flex-col rounded-2xl border transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                    isMobileExpanded
                      ? 'border-[#20A99B] bg-[#168C83] text-white shadow-[0_18px_36px_-14px_rgba(22,140,131,0.55)] sm:col-span-2 lg:col-span-1'
                      : 'border-white/12 bg-[#1A304C] text-white hover:-translate-y-0.5 hover:border-[#20A99B]/55 hover:bg-[#223F63] hover:shadow-[0_14px_28px_-14px_rgba(0,0,0,0.45)]'
                  } ${
                    isDesktopSelected
                      ? 'lg:border-[#20A99B] lg:bg-[#168C83] lg:shadow-[0_18px_36px_-14px_rgba(22,140,131,0.55)]'
                      : 'lg:border-white/12 lg:bg-[#1A304C]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => handleSelectCluster(cluster.id, e.currentTarget)}
                    aria-expanded={isMobileExpanded}
                    className="group flex flex-1 scroll-mt-20 cursor-pointer flex-col justify-between rounded-2xl p-5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#20A99B]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            isMobileExpanded ? 'text-[#F2E5D0]' : 'text-[#8DDED2]'
                          } ${isDesktopSelected ? 'lg:text-[#F2E5D0]' : 'lg:text-[#8DDED2]'}`}
                        >
                          {cluster.index}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                            isMobileExpanded ? 'text-white' : 'text-white/75 group-hover:text-white'
                          }`}
                        >
                          <span>{cluster.modules.length} modules</span>
                          <ChevronDown
                            className={`h-4 w-4 transition-transform duration-200 lg:hidden ${
                              isMobileExpanded ? 'rotate-180 text-[#F2E5D0]' : 'opacity-80'
                            }`}
                            aria-hidden="true"
                          />
                          <ArrowUpRight
                            className="hidden h-3.5 w-3.5 opacity-80 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 lg:inline-block"
                            aria-hidden="true"
                          />
                        </span>
                      </div>
                      <h3 className="mt-2.5 text-base font-semibold text-white">{cluster.title}</h3>
                      <p
                        className={`mt-1.5 text-sm leading-relaxed ${
                          isMobileExpanded ? 'text-white/95' : 'text-white/75'
                        }`}
                      >
                        {cluster.description}
                      </p>
                    </div>

                    <div
                      className={`mt-4 border-t pt-3 text-xs ${
                        isMobileExpanded
                          ? 'border-white/25 text-white/95'
                          : 'border-white/10 text-white/65'
                      }`}
                    >
                      {cluster.modules.join(' · ')}
                    </div>
                  </button>

                  {/* Mobile & Tablet Inline Detail Expansion (visible directly inside tapped card) */}
                  {isMobileExpanded && (
                    <div className="mx-3 mb-3 rounded-xl border border-white/15 bg-[#091321] p-4 shadow-inner lg:hidden">
                      <div className="flex items-center justify-between border-b border-white/12 pb-2.5">
                        <span className="font-mono text-xs font-semibold text-[#D7BA83] tabular-nums">
                          Area {cluster.index} · Modules
                        </span>
                        <span className="text-[11px] font-medium text-[#8DDED2]">
                          Hotel-scoped workspace
                        </span>
                      </div>

                      <ul className="mt-2 divide-y divide-white/10">
                        {cluster.modules.map((mod) => (
                          <li
                            key={mod}
                            className="flex items-center justify-between gap-3 py-2.5 text-sm text-white"
                          >
                            <span className="font-medium">{mod}</span>
                            <span className="shrink-0 text-xs font-medium text-[#8DDED2]">
                              Role-scoped
                            </span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-3 rounded-lg border border-[#20A99B]/30 bg-[#14263D] p-3.5">
                        <div className="text-xs font-semibold text-[#D7BA83]">
                          Operational benefit
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-white/85">
                          {cluster.outcome}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Side-by-Side Sticky Inspector Panel */}
          <div className="hidden rounded-2xl border border-white/15 bg-[#091321] p-6 shadow-[0_24px_48px_-18px_rgba(0,0,0,0.55)] sm:p-7 lg:sticky lg:top-24 lg:col-span-5 lg:block">
            <div className="flex items-center justify-between border-b border-white/12 pb-4">
              <span className="font-mono text-xs font-semibold text-[#D7BA83] tabular-nums">
                Area {selectedCluster.index}
              </span>
              <span className="text-xs font-medium text-[#8DDED2]">Hotel-scoped workspace</span>
            </div>

            <h3 className="mt-5 font-display text-2xl font-semibold text-white">
              {selectedCluster.title}
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-white/75">
              {selectedCluster.description}
            </p>

            <div className="mt-6">
              <div className="text-xs font-semibold text-white/90">
                Included application modules
              </div>
              <ul className="mt-3 divide-y divide-white/10 border-y border-white/10">
                {selectedCluster.modules.map((mod) => (
                  <li
                    key={mod}
                    className="flex items-center justify-between py-3 text-sm text-white"
                  >
                    <span className="font-medium">{mod}</span>
                    <span className="text-xs font-medium text-[#8DDED2]">Role-scoped</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-6 rounded-xl border border-[#20A99B]/30 bg-[#14263D] p-4">
              <div className="text-xs font-semibold text-[#D7BA83]">Operational benefit</div>
              <p className="mt-1 text-sm leading-relaxed text-white/85">
                {selectedCluster.outcome}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
