import { workflowSteps } from '../data/imarishaContent';

export function WorkflowSection() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-20 border-b border-[#CDE9E5] bg-[#E7F2EF] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wide text-[#116E68]">How it works</p>
            <h2
              id="how-it-works-heading"
              className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] [text-wrap:balance] sm:text-3xl lg:text-4xl"
            >
              From initial hotel setup to{' '}
              <em className="font-display italic font-medium text-[#116E68]">
                daily operational visibility.
              </em>
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-[#556375]">
            Four clear steps to bring your property, staff, and daily workflows into Imarisha Lodge.
          </p>
        </div>

        <ol className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {workflowSteps.map((item) => (
            <li
              key={item.step}
              className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-[#C6DCD7] bg-[#FAF8F4] shadow-[0_14px_30px_-18px_rgba(20,38,61,0.2)] transition-all duration-200 hover:-translate-y-1 hover:border-[#168C83]"
            >
              <div>
                <div className="flex items-center justify-between bg-[#14263D] px-5 py-3 text-xs">
                  <span className="font-mono font-semibold text-[#D7BA83] tabular-nums">
                    Step {item.step}
                  </span>
                  <span className="text-[11px] font-medium text-[#8DDED2]">Onboarding flow</span>
                </div>

                <div className="p-5 sm:p-6">
                  <h3 className="text-lg font-semibold text-[#14263D]">{item.title}</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#556375]">
                    {item.description}
                  </p>
                </div>
              </div>

              <p className="border-t border-[#DCD7CC] bg-[#ECE7DC]/75 px-5 py-3.5 text-xs leading-relaxed text-[#14263D] sm:px-6">
                {item.detail}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
