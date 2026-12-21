import { useState } from 'react';
import { Check } from 'lucide-react';
import { featureTabs } from '../data/imarishaContent';

const toneClassMap = {
  navy: 'text-[#8DDED2]',
  teal: 'text-[#20A99B]',
  gold: 'text-[#D7BA83]',
  neutral: 'text-white/75',
} as const;

export function FeatureShowcase() {
  const [activeId, setActiveId] = useState<string>(featureTabs[0].id);
  const activeFeature = featureTabs.find((tab) => tab.id === activeId) ?? featureTabs[0];

  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="scroll-mt-20 border-b border-[#DCD7CC] bg-[#F6F4EF] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-wide text-[#116E68]">
            Product capabilities
          </p>
          <h2
            id="features-heading"
            className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] [text-wrap:balance] sm:text-3xl lg:text-4xl"
          >
            Focused workflows across{' '}
            <em className="font-display italic font-medium text-[#116E68]">
              every hotel department.
            </em>
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[#556375]">
            Explore the core operational modules built into Imarisha Lodge System. Select a module below to
            review its capabilities and an illustrative interface snapshot.
          </p>
        </div>

        {/* Interactive Feature Tabs: Single-row swipe on mobile, wrapped on desktop */}
        <div
          role="tablist"
          aria-label="Imarisha Lodge System feature modules"
          className="mt-8 flex flex-nowrap gap-2 overflow-x-auto rounded-2xl border border-[#DCD7CC] bg-[#EAE5DA] p-2 sm:flex-wrap sm:overflow-visible"
        >
          {featureTabs.map((tab) => {
            const isSelected = tab.id === activeFeature.id;
            return (
              <button
                key={tab.id}
                id={`feature-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`feature-panel-${tab.id}`}
                onClick={() => setActiveId(tab.id)}
                className={`min-h-[40px] cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83] ${
                  isSelected
                    ? 'bg-[#14263D] text-white shadow-[0_8px_18px_-6px_rgba(20,38,61,0.45)]'
                    : 'bg-[#FAF8F4] text-[#14263D] hover:-translate-y-0.5 hover:bg-[#168C83] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Active Feature Detail Split */}
        <div
          id={`feature-panel-${activeFeature.id}`}
          role="tabpanel"
          aria-labelledby={`feature-tab-${activeFeature.id}`}
          className="mt-6 grid grid-cols-1 gap-8 rounded-2xl border border-[#DCD7CC] bg-[#FAF8F4] p-5 shadow-[0_16px_34px_-20px_rgba(20,38,61,0.16)] sm:p-8 lg:grid-cols-12 lg:items-stretch"
        >
          <div className="flex min-w-0 flex-col justify-between lg:col-span-5">
            <div>
              <p className="text-xs font-semibold text-[#116E68]">{activeFeature.label}</p>
              <h3 className="mt-2 font-display text-2xl font-semibold text-[#14263D]">
                {activeFeature.title}
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#556375]">
                {activeFeature.summary}
              </p>

              <ul className="mt-6 space-y-3">
                {activeFeature.capabilities.map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm text-[#1E293B]">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#168C83]"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="mt-6 border-t border-[#DCD7CC] pt-4 text-xs leading-relaxed text-[#556375]">
              {activeFeature.scopeNote}
            </p>
          </div>

          {/* Deep Slate Illustrative UI Preview Panel */}
          <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#14263D] bg-[#14263D] p-5 text-white shadow-[0_20px_40px_-20px_rgba(20,38,61,0.55)] sm:p-6 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/12 pb-3">
                <span className="text-sm font-semibold text-white">
                  {activeFeature.previewTitle}
                </span>
                <span className="text-xs font-medium text-[#8DDED2]">Sample data</span>
              </div>

              {/* Mobile Stacked Preview Cards (no horizontal table clipping) */}
              <div className="mt-4 space-y-2.5 sm:hidden">
                {activeFeature.previewRows.map((row) => (
                  <div
                    key={row.primary}
                    className="rounded-xl border border-white/10 bg-[#091321]/70 p-3.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-white">{row.primary}</span>
                      <span className="shrink-0 font-mono font-semibold text-[#D7BA83] tabular-nums">
                        {row.metric}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-white/70">{row.secondary}</span>
                      <span className={`shrink-0 font-medium ${toneClassMap[row.tone]}`}>
                        {row.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Tablet/Desktop Table View */}
              <div className="mt-4 hidden overflow-x-auto sm:block">
                <table className="w-full min-w-[420px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/12 text-white/65">
                      <th className="py-2 pr-3 font-medium">{activeFeature.previewColumns[0]}</th>
                      <th className="py-2 pr-3 font-medium">{activeFeature.previewColumns[1]}</th>
                      <th className="py-2 pr-3 font-medium">{activeFeature.previewColumns[2]}</th>
                      <th className="py-2 text-right font-medium">
                        {activeFeature.previewColumns[3]}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {activeFeature.previewRows.map((row) => (
                      <tr key={row.primary} className="transition-colors hover:bg-white/6">
                        <td className="py-3.5 pr-3 font-semibold text-white">{row.primary}</td>
                        <td className="py-3.5 pr-3 text-white/75">{row.secondary}</td>
                        <td className={`py-3.5 pr-3 font-medium ${toneClassMap[row.tone]}`}>
                          {row.status}
                        </td>
                        <td className="py-3.5 text-right font-mono font-medium text-[#D7BA83] tabular-nums">
                          {row.metric}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="mt-6 border-t border-white/12 pt-3 text-xs text-white/65">
              Illustrative preview — actual views depend on your configured hotel settings and role
              permissions.
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
