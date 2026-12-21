import { useState } from 'react';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { departmentLinks } from '../data/imarishaContent';

export function DepartmentWorkflow() {
  const [activeLinkId, setActiveLinkId] = useState<string>(departmentLinks[0].id);
  const [mobileOpenId, setMobileOpenId] = useState<string | null>(departmentLinks[0].id);
  const activeLink =
    departmentLinks.find((link) => link.id === activeLinkId) ?? departmentLinks[0];

  function handleSelectLink(id: string, el: HTMLButtonElement) {
    setActiveLinkId(id);
    if (window.innerWidth < 1024) {
      const willOpen = mobileOpenId !== id;
      setMobileOpenId(willOpen ? id : null);
      if (willOpen) {
        requestAnimationFrame(() => {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
    } else {
      setMobileOpenId(id);
    }
  }

  return (
    <section
      aria-labelledby="connected-departments-heading"
      className="border-b border-[#DCD7CC] bg-[#ECE7DC] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-wide text-[#116E68]">
            Connected departments
          </p>
          <h2
            id="connected-departments-heading"
            className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] [text-wrap:balance] sm:text-3xl lg:text-4xl"
          >
            How daily workflows stay{' '}
            <em className="font-display italic font-medium text-[#116E68]">
              aligned across teams.
            </em>
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[#556375]">
            In Imarisha Lodge System, front desk records, room status, housekeeping, maintenance, dining,
            and staff access share one hotel-scoped model instead of isolated spreadsheets.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          {/* Interactive Department Connection List */}
          <div className="space-y-2.5 lg:col-span-7">
            {departmentLinks.map((item) => {
              const isDesktopSelected = item.id === activeLink.id;
              const isMobileExpanded = item.id === mobileOpenId;
              return (
                <div
                  key={item.id}
                  className={`overflow-hidden rounded-xl border transition-all duration-150 ${
                    isMobileExpanded
                      ? 'border-[#14263D] bg-[#14263D] text-white shadow-[0_12px_24px_-12px_rgba(20,38,61,0.45)]'
                      : 'border-[#DCD7CC] bg-[#FAF8F4] text-[#14263D] hover:-translate-y-0.5 hover:border-[#168C83]/50 hover:bg-[#E7F2EF]'
                  } ${
                    isDesktopSelected
                      ? 'lg:border-[#14263D] lg:bg-[#14263D] lg:text-white lg:shadow-[0_12px_24px_-12px_rgba(20,38,61,0.45)]'
                      : 'lg:border-[#DCD7CC] lg:bg-[#FAF8F4] lg:text-[#14263D]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => handleSelectLink(item.id, e.currentTarget)}
                    aria-expanded={isMobileExpanded}
                    className="group flex w-full scroll-mt-20 cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <span>{item.from}</span>
                        <ArrowRight
                          className={`h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5 ${
                            isMobileExpanded ? 'text-[#20A99B]' : 'text-[#168C83]'
                          } ${isDesktopSelected ? 'lg:text-[#20A99B]' : 'lg:text-[#168C83]'}`}
                          aria-hidden="true"
                        />
                        <span>{item.to}</span>
                      </div>
                      <div
                        className={`mt-1 text-xs ${
                          isMobileExpanded ? 'text-white/75' : 'text-[#556375]'
                        } ${isDesktopSelected ? 'lg:text-white/75' : 'lg:text-[#556375]'}`}
                      >
                        {item.relationship}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        isMobileExpanded
                          ? 'bg-[#168C83] text-white'
                          : 'bg-[#EAE5DA] text-[#14263D] group-hover:bg-[#168C83] group-hover:text-white'
                      } ${
                        isDesktopSelected
                          ? 'lg:bg-[#168C83] lg:text-white'
                          : 'lg:bg-[#EAE5DA] lg:text-[#14263D]'
                      }`}
                    >
                      <span>{isMobileExpanded ? 'Viewing' : 'Inspect'}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform duration-200 lg:hidden ${
                          isMobileExpanded ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>

                  {/* Mobile Inline Detail Card (expands right inside tapped item) */}
                  {isMobileExpanded && (
                    <div className="mx-3 mb-3 rounded-xl border border-white/12 bg-[#091321] p-4 text-white lg:hidden">
                      <div className="text-[11px] font-semibold text-[#8DDED2]">
                        Shared workflow relationship
                      </div>

                      <div className="mt-3 flex flex-col gap-2">
                        <div className="rounded-lg border border-white/10 bg-[#1A304C] p-3">
                          <div className="text-[11px] text-white/65">Source workflow</div>
                          <div className="mt-0.5 text-sm font-semibold text-white">{item.from}</div>
                        </div>

                        <div className="flex items-center justify-center py-0.5">
                          <div className="flex items-center gap-2 text-[11px] font-medium text-[#D7BA83]">
                            <span className="h-px w-5 bg-white/20" aria-hidden="true" />
                            <span>{item.relationship}</span>
                            <span className="h-px w-5 bg-white/20" aria-hidden="true" />
                          </div>
                        </div>

                        <div className="rounded-lg border border-white/10 bg-[#1A304C] p-3">
                          <div className="text-[11px] text-white/65">Connected outcome</div>
                          <div className="mt-0.5 text-sm font-semibold text-[#8DDED2]">
                            {item.to}
                          </div>
                        </div>
                      </div>

                      <p className="mt-3.5 border-t border-white/12 pt-3 text-xs leading-relaxed text-white/80">
                        {item.explanation}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop Side-by-Side Sticky Visual Flow Card */}
          <div className="hidden rounded-2xl border border-[#14263D] bg-[#14263D] p-6 text-white shadow-[0_20px_40px_-18px_rgba(20,38,61,0.5)] sm:p-7 lg:sticky lg:top-24 lg:col-span-5 lg:block">
            <div className="text-xs font-semibold text-[#8DDED2]">
              Shared workflow relationship
            </div>

            <div className="mt-5 flex flex-col gap-3">
              <div className="rounded-xl border border-white/12 bg-[#1A304C] p-4">
                <div className="text-xs text-white/65">Source workflow</div>
                <div className="mt-1 text-base font-semibold text-white">{activeLink.from}</div>
              </div>

              <div className="flex items-center justify-center py-1">
                <div className="flex items-center gap-2 text-xs font-medium text-[#D7BA83]">
                  <span className="h-px w-6 bg-white/20" aria-hidden="true" />
                  <span>{activeLink.relationship}</span>
                  <span className="h-px w-6 bg-white/20" aria-hidden="true" />
                </div>
              </div>

              <div className="rounded-xl border border-white/12 bg-[#1A304C] p-4">
                <div className="text-xs text-white/65">Connected outcome</div>
                <div className="mt-1 text-base font-semibold text-[#8DDED2]">{activeLink.to}</div>
              </div>
            </div>

            <p className="mt-5 border-t border-white/12 pt-4 text-sm leading-relaxed text-white/80">
              {activeLink.explanation}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
