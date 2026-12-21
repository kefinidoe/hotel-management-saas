import { operationalGaps } from '../data/imarishaContent';

export function ProblemSection() {
  return (
    <section
      aria-labelledby="problem-heading"
      className="border-b border-[#DCD7CC] bg-[#ECE7DC] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
          {/* Left Editorial Statement */}
          <div className="lg:col-span-5 lg:sticky lg:top-24">
            <p className="text-xs font-semibold tracking-wide text-[#116E68]">
              Why hotels outgrow disconnected tools
            </p>
            <h2
              id="problem-heading"
              className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] [text-wrap:balance] sm:text-3xl lg:text-4xl"
            >
              When departments work in separate files,{' '}
              <em className="font-display italic font-medium text-[#116E68]">
                shift handovers break down.
              </em>
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#556375]">
              Most properties do not struggle from lack of effort—they lose visibility because
              reservations, room cleaning, restaurant orders, maintenance, and folios live in
              separate places.
            </p>

            <div className="mt-8 rounded-2xl border border-[#14263D] bg-[#14263D] p-6 text-white shadow-[0_18px_36px_-18px_rgba(20,38,61,0.45)]">
              <div className="text-xs font-semibold tracking-wide text-[#D7BA83]">
                What changes in one workspace
              </div>
              <p className="mt-2 text-sm leading-relaxed text-white/85">
                Every team works from the same hotel-scoped records—from pre-arrival room
                assignment through checkout settlement and management reporting.
              </p>
            </div>
          </div>

          {/* Right Contrast Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
            {operationalGaps.map((item, idx) => (
              <article
                key={item.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#DCD7CC] bg-[#FAF8F4] shadow-[0_10px_24px_-16px_rgba(20,38,61,0.16)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#168C83]/45"
              >
                <div className="flex items-center justify-between bg-[#14263D] px-5 py-2.5">
                  <span className="font-mono text-xs font-semibold text-[#D7BA83] tabular-nums">
                    Gap 0{idx + 1}
                  </span>
                  <span className="text-[11px] font-medium text-[#8DDED2]">
                    Unified in Imarisha Lodge System
                  </span>
                </div>

                <div className="flex-1 p-5">
                  <h3 className="text-base font-semibold text-[#14263D]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#556375]">{item.problem}</p>
                </div>

                <div className="border-t border-[#DCD7CC] bg-[#E7F2EF] px-5 py-3 text-xs font-medium leading-relaxed text-[#116E68]">
                  {item.resolution}
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
