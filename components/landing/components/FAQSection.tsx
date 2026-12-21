import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { faqItems } from '../data/imarishaContent';

export function FAQSection() {
  const [openId, setOpenId] = useState<string | null>(faqItems[0].id);

  function toggleItem(id: string) {
    setOpenId((prev) => (prev === id ? null : id));
  }

  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="scroll-mt-20 border-b border-[#DCD7CC] bg-[#F6F4EF] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-wide text-[#116E68]">
            Frequently asked questions
          </p>
          <h2
            id="faq-heading"
            className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] [text-wrap:balance] sm:text-3xl"
          >
            Clear answers about{' '}
            <em className="font-display italic font-medium text-[#116E68]">
              Imarisha Lodge System’s scope and workflow.
            </em>
          </h2>
        </div>

        <div className="mt-10 space-y-3">
          {faqItems.map((item) => {
            const isOpen = openId === item.id;
            const panelId = `faq-panel-${item.id}`;
            const buttonId = `faq-button-${item.id}`;

            return (
              <div
                key={item.id}
                className={`overflow-hidden rounded-2xl border transition-colors ${
                  isOpen
                    ? 'border-[#168C83] bg-[#FAF8F4] shadow-[0_12px_28px_-16px_rgba(20,38,61,0.16)]'
                    : 'border-[#DCD7CC] bg-[#FAF8F4]'
                }`}
              >
                <h3>
                  <button
                    id={buttonId}
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => toggleItem(item.id)}
                    className={`flex min-h-[58px] w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#168C83] ${
                      isOpen
                        ? 'bg-[#14263D] text-white'
                        : 'bg-[#FAF8F4] text-[#14263D] hover:bg-[#E7F2EF]'
                    }`}
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
                        isOpen ? 'rotate-180 text-[#8DDED2]' : 'text-[#116E68]'
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                {isOpen && (
                  <div
                    id={panelId}
                    role="region"
                    aria-labelledby={buttonId}
                    className="px-5 pt-4 pb-5 text-sm leading-relaxed text-[#556375]"
                  >
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
