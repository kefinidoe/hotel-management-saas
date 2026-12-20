const frontDeskImg = "/images/landing/front-desk.jpg";
const hotelLobbyImg = "/images/landing/hotel-lobby.jpg";
const hotelRestaurantImg = "/images/landing/hotel-restaurant.jpg";
const hotelSuiteImg = "/images/landing/hotel-suite.jpg";
const safariLodgeImg = "/images/landing/safari-lodge.jpg";
import { audienceSegments } from '../data/imarishaContent';

const segmentMedia: Record<string, { src: string; alt: string }> = {
  independent: {
    src: frontDeskImg,
    alt: 'Hotel front desk reception workspace with natural window light',
  },
  boutique: {
    src: hotelSuiteImg,
    alt: 'Boutique hotel bedroom suite with timber and crisp linen',
  },
  resorts: {
    src: hotelRestaurantImg,
    alt: 'Resort dining room with timber tables and warm lighting',
  },
  lodges: {
    src: safariLodgeImg,
    alt: 'East African lodge veranda overlooking green highland hills',
  },
  'guest-houses': {
    src: hotelSuiteImg,
    alt: 'Welcoming guest house suite ready for incoming arrivals',
  },
  groups: {
    src: hotelLobbyImg,
    alt: 'Architectural hospitality lobby shared across property operations',
  },
};

export function AudienceSection() {
  return (
    <section
      id="solutions"
      aria-labelledby="audience-heading"
      className="scroll-mt-20 border-b border-white/10 bg-[#0E1C2F] py-16 text-white sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wide text-[#8DDED2]">
              Built for every hospitality format
            </p>
            <h2
              id="audience-heading"
              className="mt-2 font-sans text-2xl font-bold tracking-tight text-white [text-wrap:balance] sm:text-3xl lg:text-4xl"
            >
              Structured workflows matched to{' '}
              <em className="font-display italic font-medium text-[#D7BA83]">
                how your property runs.
              </em>
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-white/75">
            Designed for owners, general managers, receptionists, and department teams across Kenya,
            East Africa, and international hospitality businesses.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {audienceSegments.map((segment) => {
            const media = segmentMedia[segment.id];
            return (
              <article key={segment.id} className="group flex flex-col overflow-hidden rounded-2xl border border-white/14 bg-[#14263D] shadow-[0_20px_42px_-20px_rgba(0,0,0,0.55)] transition-all duration-200 hover:-translate-y-1 hover:border-[#20A99B]/60">
                {/* Graded Real Property Photo + Overlaid Dark-Glass SaaS UI Card */}
                <div className="relative h-52 overflow-hidden border-b border-white/12">
                  {media && (
                    <img
                      src={media.src}
                      alt={media.alt}
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105"
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#0E1C2F] via-[#14263D]/60 to-[#14263D]/25"
                  />

                  <div className="absolute inset-x-3 bottom-3 rounded-xl border border-white/18 bg-[#091321]/88 p-3 backdrop-blur-md">
                    <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                      <span className="text-[11px] font-semibold text-[#8DDED2]">
                        {segment.previewLabel}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#D7BA83] tabular-nums">
                        {segment.previewMetricValue}
                      </span>
                    </div>

                    <ul className="mt-1.5 space-y-1">
                      {segment.previewRows.map((row) => (
                        <li
                          key={row.label}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="truncate font-medium text-white/90">{row.label}</span>
                          <span className="shrink-0 font-mono text-[10px] text-white/65">
                            {row.state}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <h3 className="text-base font-semibold text-white transition-colors group-hover:text-[#8DDED2]">
                      {segment.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-white/75">
                      {segment.summary}
                    </p>
                  </div>

                  <p className="mt-5 border-t border-white/12 pt-3 text-xs font-medium text-[#8DDED2]">
                    {segment.fit}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
