import { useState } from 'react';

const categoryComparison = [
  { label: 'Standard', value: 78, rooms: '14 / 18 rooms' },
  { label: 'Deluxe', value: 64, rooms: '9 / 14 rooms' },
  { label: 'Suites', value: 50, rooms: '3 / 6 rooms' },
  { label: 'Cottages', value: 83, rooms: '5 / 6 rooms' },
];

const chargeDistribution = [
  { label: 'Room stays', share: 64, color: '#14263D' },
  { label: 'Restaurant POS', share: 24, color: '#168C83' },
  { label: 'Meal plans & extras', share: 12, color: '#C49A55' },
];

const weeklyTrend = [
  { day: 'Mon', rate: 58 },
  { day: 'Tue', rate: 62 },
  { day: 'Wed', rate: 68 },
  { day: 'Thu', rate: 72 },
  { day: 'Fri', rate: 84 },
  { day: 'Sat', rate: 88 },
  { day: 'Sun', rate: 75 },
];

export function ReportsPreview() {
  const [hoveredBarIndex, setHoveredBarIndex] = useState<number | null>(null);
  const [hoveredSliceIndex, setHoveredSliceIndex] = useState<number | null>(null);
  const [hoveredPointIndex, setHoveredPointIndex] = useState<number | null>(null);

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let cumulativeShare = 0;

  const chartWidth = 280;
  const chartHeight = 120;
  const padX = 16;
  const padY = 14;
  const innerW = chartWidth - padX * 2;
  const innerH = chartHeight - padY * 2;

  const points = weeklyTrend.map((pt, idx) => {
    const x = padX + (idx / (weeklyTrend.length - 1)) * innerW;
    const y = padY + innerH - ((pt.rate - 40) / 60) * innerH;
    return { ...pt, x, y };
  });

  const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <section
      id="reports"
      aria-labelledby="reports-heading"
      className="scroll-mt-20 border-b border-[#DCD7CC] bg-[#F6F4EF] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wide text-[#116E68]">
              Reports and analytics
            </p>
            <h2
              id="reports-heading"
              className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] [text-wrap:balance] sm:text-3xl lg:text-4xl"
            >
              Operational and financial summaries built for{' '}
              <em className="font-display italic font-medium text-[#116E68]">
                management review.
              </em>
            </h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-[#556375]">
            Imarisha Lodge System provides visual summaries and operational reports scoped to your hotel’s
            own recorded data and staff permissions.
          </p>
        </div>

        <div className="mt-4 text-xs font-medium text-[#556375]">
          Illustrative preview · Sample figures shown below are for interface demonstration only and
          do not represent live hotel performance.
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* 1. Bar Chart: Category Comparison */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#DCD7CC] bg-[#FAF8F4] shadow-[0_14px_30px_-18px_rgba(20,38,61,0.16)] transition-transform duration-200 hover:-translate-y-0.5">
            <div>
              <div className="flex items-baseline justify-between gap-2 bg-[#14263D] px-6 py-4 text-white">
                <h3 className="font-display text-base font-semibold text-white">
                  Room category occupancy
                </h3>
                <span className="text-xs text-[#8DDED2]">Sample view</span>
              </div>

              <div className="p-6">
                <p className="text-xs text-[#556375]">
                  Sample comparison across configured room types
                </p>

                <div
                  className="mt-5 space-y-3.5"
                  role="list"
                  aria-label="Sample room category occupancy"
                >
                  {categoryComparison.map((item, idx) => {
                    const isHovered = hoveredBarIndex === idx;
                    return (
                      <div
                        key={item.label}
                        role="listitem"
                        onClick={() => setHoveredBarIndex(isHovered ? null : idx)}
                        onMouseEnter={() => setHoveredBarIndex(idx)}
                        onMouseLeave={() => setHoveredBarIndex(null)}
                        className="cursor-pointer space-y-1.5 rounded-lg p-1.5 transition-colors hover:bg-[#EAE5DA]/60"
                      >
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-medium text-[#14263D]">{item.label}</span>
                          <span className="font-mono font-semibold text-[#116E68] tabular-nums">
                            {isHovered ? item.rooms : `${item.value}%`}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-sm border border-[#DCD7CC] bg-[#ECE7DC]">
                          <div
                            className={`h-full transition-colors duration-150 ${
                              isHovered ? 'bg-[#168C83]' : 'bg-[#14263D]'
                            }`}
                            style={{ width: `${item.value}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <p className="border-t border-[#DCD7CC] bg-[#ECE7DC]/70 px-6 py-3.5 text-xs text-[#556375]">
              Comparison view helps managers review room-type utilisation across sample categories.
            </p>
          </article>

          {/* 2. Donut Chart: Charge Distribution */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#DCD7CC] bg-[#FAF8F4] shadow-[0_14px_30px_-18px_rgba(20,38,61,0.16)] transition-transform duration-200 hover:-translate-y-0.5">
            <div>
              <div className="flex items-baseline justify-between gap-2 bg-[#14263D] px-6 py-4 text-white">
                <h3 className="font-display text-base font-semibold text-white">
                  Recorded charge mix
                </h3>
                <span className="text-xs text-[#8DDED2]">Sample view</span>
              </div>

              <div className="p-6">
                <p className="text-xs text-[#556375]">
                  Sample distribution across stays, POS, and meal plans
                </p>

                <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row lg:flex-col xl:flex-row">
                  <svg
                    width="120"
                    height="120"
                    viewBox="0 0 120 120"
                    role="img"
                    aria-label="Illustrative donut chart showing 64% room stays, 24% restaurant POS, and 12% meal plans and extras"
                    className="shrink-0"
                  >
                    <circle
                      cx="60"
                      cy="60"
                      r={radius}
                      fill="none"
                      stroke="#ECE7DC"
                      strokeWidth="16"
                    />
                    {chargeDistribution.map((slice, idx) => {
                      const dashLength = (slice.share / 100) * circumference;
                      const dashOffset = -(cumulativeShare / 100) * circumference;
                      cumulativeShare += slice.share;
                      const isHovered = hoveredSliceIndex === idx;
                      return (
                        <circle
                          key={slice.label}
                          cx="60"
                          cy="60"
                          r={radius}
                          fill="none"
                          stroke={slice.color}
                          strokeWidth={isHovered ? '19' : '16'}
                          strokeDasharray={`${dashLength} ${circumference - dashLength}`}
                          strokeDashoffset={dashOffset}
                          transform="rotate(-90 60 60)"
                          className="cursor-pointer transition-all duration-150"
                          onMouseEnter={() => setHoveredSliceIndex(idx)}
                          onMouseLeave={() => setHoveredSliceIndex(null)}
                        />
                      );
                    })}
                    <text
                      x="60"
                      y="58"
                      textAnchor="middle"
                      className="fill-[#14263D] font-mono text-sm font-semibold tabular-nums"
                    >
                      {hoveredSliceIndex !== null
                        ? `${chargeDistribution[hoveredSliceIndex].share}%`
                        : '100%'}
                    </text>
                    <text
                      x="60"
                      y="72"
                      textAnchor="middle"
                      className="fill-[#556375] text-[9px]"
                    >
                      {hoveredSliceIndex !== null
                        ? chargeDistribution[hoveredSliceIndex].label
                        : 'Sample mix'}
                    </text>
                  </svg>

                  <ul className="w-full space-y-2 text-xs">
                    {chargeDistribution.map((slice, idx) => (
                      <li
                        key={slice.label}
                        onClick={() =>
                          setHoveredSliceIndex(hoveredSliceIndex === idx ? null : idx)
                        }
                        onMouseEnter={() => setHoveredSliceIndex(idx)}
                        onMouseLeave={() => setHoveredSliceIndex(null)}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 transition-colors ${
                          hoveredSliceIndex === idx
                            ? 'bg-[#E7F2EF] ring-1 ring-[#168C83]/40'
                            : 'bg-[#ECE7DC]/70 hover:bg-[#E7F2EF]'
                        }`}
                      >
                        <span className="flex items-center gap-2 text-[#14263D]">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-sm"
                            style={{ backgroundColor: slice.color }}
                            aria-hidden="true"
                          />
                          <span>{slice.label}</span>
                        </span>
                        <span className="font-mono font-semibold text-[#14263D] tabular-nums">
                          {slice.share}%
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <p className="border-t border-[#DCD7CC] bg-[#ECE7DC]/70 px-6 py-3.5 text-xs text-[#556375]">
              Distributions reflect hotel-scoped folio and restaurant postings when connected.
            </p>
          </article>

          {/* 3. Line Chart: Weekly Occupancy Trend */}
          <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#DCD7CC] bg-[#FAF8F4] shadow-[0_14px_30px_-18px_rgba(20,38,61,0.16)] transition-transform duration-200 hover:-translate-y-0.5">
            <div>
              <div className="flex items-baseline justify-between gap-2 bg-[#14263D] px-6 py-4 text-white">
                <h3 className="font-display text-base font-semibold text-white">
                  Weekly stay trend
                </h3>
                <span className="text-xs text-[#8DDED2]">Sample view</span>
              </div>

              <div className="p-6">
                <p className="text-xs text-[#556375]">
                  Sample 7-day occupancy pattern (Mon–Sun)
                </p>

                <div className="mt-5">
                  <svg
                    viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                    className="h-36 w-full overflow-visible"
                    role="img"
                    aria-label="Illustrative line chart of sample weekly occupancy from 58% on Monday to 88% on Saturday and 75% on Sunday"
                  >
                    {[0, 0.5, 1].map((step) => {
                      const y = padY + step * innerH;
                      return (
                        <line
                          key={step}
                          x1={padX}
                          y1={y}
                          x2={chartWidth - padX}
                          y2={y}
                          stroke="#DCD7CC"
                          strokeWidth="1"
                        />
                      );
                    })}

                    <polyline
                      fill="none"
                      stroke="#168C83"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polylinePoints}
                    />

                    {points.map((pt, idx) => {
                      const isHovered = hoveredPointIndex === idx;
                      return (
                        <g
                          key={pt.day}
                          onMouseEnter={() => setHoveredPointIndex(idx)}
                          onMouseLeave={() => setHoveredPointIndex(null)}
                          className="cursor-pointer"
                        >
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isHovered ? 5.5 : 3.5}
                            fill={isHovered ? '#C49A55' : '#FAF8F4'}
                            stroke="#14263D"
                            strokeWidth="2"
                          />
                        </g>
                      );
                    })}
                  </svg>

                  <div className="mt-2 flex items-center justify-between px-1 text-xs text-[#556375]">
                    {points.map((pt, idx) => (
                      <button
                        key={pt.day}
                        type="button"
                        onClick={() =>
                          setHoveredPointIndex(hoveredPointIndex === idx ? null : idx)
                        }
                        onMouseEnter={() => setHoveredPointIndex(idx)}
                        className={`cursor-pointer rounded px-1.5 py-0.5 font-mono tabular-nums transition-colors ${
                          hoveredPointIndex === idx
                            ? 'bg-[#14263D] font-semibold text-white'
                            : 'hover:bg-[#EAE5DA] hover:text-[#14263D]'
                        }`}
                      >
                        {hoveredPointIndex === idx ? `${pt.rate}%` : pt.day}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <p className="border-t border-[#DCD7CC] bg-[#ECE7DC]/70 px-6 py-3.5 text-xs text-[#556375]">
              Live reporting uses actual property occupancy and permissions inside your account.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}
