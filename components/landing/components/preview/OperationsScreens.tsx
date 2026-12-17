import { useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  CheckCircle2,
  LogIn,
  LogOut,
  Wrench,
} from 'lucide-react';
import {
  calendarDays,
  formatKes,
  HousekeepingStage,
  HousekeepingTask,
  ReservationItem,
  revenueBars7d,
  RoomRecord,
  RoomStatus,
  SaaSRouteId,
} from './previewData';

interface DashboardViewProps {
  rooms: RoomRecord[];
  reservations: ReservationItem[];
  onNavigate: (route: SaaSRouteId) => void;
  onSelectRoom: (roomNum: string) => void;
}

export function DashboardView({
  rooms,
  reservations,
  onNavigate,
  onSelectRoom,
}: DashboardViewProps) {
  const [revenueMode, setRevenueMode] = useState<'Collected' | 'Billed'>('Collected');
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(revenueBars7d.length - 1);
  const [roomFilter, setRoomFilter] = useState<'ALL' | RoomStatus>('ALL');

  const occupiedCount = rooms.filter((r) => r.status === 'OCCUPIED').length;
  const readyCount = rooms.filter((r) => r.status === 'READY').length;
  const cleaningCount = rooms.filter((r) => r.status === 'CLEANING' || r.status === 'DIRTY').length;
  const occupancyPct = Math.round((occupiedCount / rooms.length) * 100);
  const arrivalsCount = reservations.filter((r) => r.status === 'ARRIVING').length;
  const departuresCount = reservations.filter((r) => r.status === 'CHECKOUT_DUE').length;

  const filteredRooms =
    roomFilter === 'ALL' ? rooms.slice(0, 6) : rooms.filter((r) => r.status === roomFilter).slice(0, 6);

  const activeDay = revenueBars7d[selectedDayIdx];
  const sevenDayCollected = revenueBars7d.reduce((acc, d) => acc + d.collected, 0);
  const sevenDayBilled = revenueBars7d.reduce((acc, d) => acc + d.billed, 0);

  return (
    <div className="space-y-4">
      {/* Indigo Property Hero Banner (matches live SaaS screenshot 1) */}
      <div className="flex flex-col gap-4 rounded-2xl bg-gradient-to-r from-[#0D0444] via-[#150A63] to-[#0E1E59] p-4 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#D7BA83] uppercase">
            — YOUR PROPERTY AT A GLANCE
          </p>
          <h3 className="mt-1 font-sans text-lg font-bold tracking-tight text-white sm:text-xl">
            Overview — Savannah Crest Lodge
          </h3>
          <p className="mt-0.5 text-xs text-white/70">
            Active workspace: <span className="font-mono text-white">@savannah-crest</span> · Africa/Nairobi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('front-desk')}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#0E6E68] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#168C83] whitespace-nowrap"
          >
            <BedDouble className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Front Desk</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pricing')}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
          >
            <span>Pricing &amp; Rates</span>
          </button>
        </div>
      </div>

      {/* Property Snapshot: 4 White Metric Cards */}
      <div>
        <div className="mb-2.5 flex items-baseline justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
              PROPERTY SNAPSHOT
            </p>
            <h4 className="text-sm font-bold text-[#0D0444]">Today at your property</h4>
          </div>
          <span className="text-[11px] text-[#64748B]">Click modules or rooms to test</span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5 shadow-[0_1px_3px_rgba(13,4,68,0.04)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold tracking-wide text-[#64748B] uppercase">
                Occupancy
              </span>
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#E6F4F2] text-[#0E6E68]">
                <BedDouble className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-1.5 font-sans text-2xl font-bold text-[#0D0444] tabular-nums">
              {occupancyPct}%
            </div>
            <div className="text-[11px] text-[#64748B] tabular-nums">
              {occupiedCount} of {rooms.length} rooms occupied
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5 shadow-[0_1px_3px_rgba(13,4,68,0.04)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold tracking-wide text-[#64748B] uppercase">
                Available Rooms
              </span>
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#EAF7EE] text-[#15803D]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-1.5 font-sans text-2xl font-bold text-[#0D0444] tabular-nums">
              {readyCount}
            </div>
            <div className="text-[11px] text-[#64748B] tabular-nums">
              of {rooms.length} total ready
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5 shadow-[0_1px_3px_rgba(13,4,68,0.04)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold tracking-wide text-[#64748B] uppercase">
                Arrivals
              </span>
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#EBF3FF] text-[#1D4ED8]">
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-1.5 font-sans text-2xl font-bold text-[#0D0444] tabular-nums">
              {arrivalsCount}
            </div>
            <div className="text-[11px] text-[#64748B]">expected today</div>
          </div>

          <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5 shadow-[0_1px_3px_rgba(13,4,68,0.04)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold tracking-wide text-[#64748B] uppercase">
                Departures
              </span>
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#FEF5E7] text-[#B45309]">
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-1.5 font-sans text-2xl font-bold text-[#0D0444] tabular-nums">
              {departuresCount}
            </div>
            <div className="text-[11px] text-[#64748B]">expected today</div>
          </div>
        </div>
      </div>

      {/* Bottom Split: Revenue Analytics + Live Occupancy (matches screenshots 2–3) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-4 shadow-[0_1px_3px_rgba(13,4,68,0.04)] xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[#0D0444]">
                Revenue Analytics{' '}
                <span className="text-xs font-normal text-[#64748B]">Last 7 days (GMT+3)</span>
              </h4>
              <p className="text-[11px] text-[#64748B]">
                Daily collections, folio charges, and payment channels
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg bg-[#F3F1EC] p-0.5 text-[11px]">
                {(['Collected', 'Billed'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setRevenueMode(tab)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      revenueMode === tab
                        ? 'bg-white text-[#0D0444] shadow-sm'
                        : 'text-[#64748B] hover:text-[#0D0444]'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0E6E68] hover:underline whitespace-nowrap"
              >
                <span>Full Reports</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-3 border-b border-[#EFECE6] pb-3">
            <div>
              <div className="text-[10px] font-semibold text-[#64748B] uppercase">7-Day Collected</div>
              <div className="font-sans text-sm font-bold text-[#0D0444] tabular-nums sm:text-base">
                {sevenDayCollected.toLocaleString('en-US')}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold text-[#64748B] uppercase">7-Day Billed</div>
              <div className="font-sans text-sm font-bold text-[#0D0444] tabular-nums sm:text-base">
                {sevenDayBilled.toLocaleString('en-US')}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold text-[#64748B] uppercase">Daily Average</div>
              <div className="font-sans text-sm font-bold text-[#0E6E68] tabular-nums sm:text-base">
                {Math.round(sevenDayCollected / 7).toLocaleString('en-US')}
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-lg bg-[#FAF9F5] px-3 py-2 text-xs">
            <span className="font-semibold text-[#0D0444]">
              {activeDay.day}, Dec {activeDay.date}
            </span>
            <span className="mx-2 text-[#CBD5E1]">·</span>
            <span className="text-[#475569] tabular-nums">
              {revenueMode}:{' '}
              <strong className="text-[#0D0444]">
                {(revenueMode === 'Collected' ? activeDay.collected : activeDay.billed).toLocaleString('en-US')}
              </strong>
            </span>
            <span className="mx-2 text-[#CBD5E1]">·</span>
            <span className="text-[#64748B] tabular-nums">{activeDay.payments} payments</span>
          </div>

          {/* Interactive 7-Day Indigo Vertical Bars */}
          <div className="mt-3 flex h-24 items-end justify-between gap-2 px-1">
            {revenueBars7d.map((pt, idx) => {
              const isSelected = idx === selectedDayIdx;
              const barH = revenueMode === 'Collected' ? pt.pctHeight : Math.min(100, pt.pctHeight + 8);
              return (
                <button
                  key={pt.day}
                  type="button"
                  onClick={() => setSelectedDayIdx(idx)}
                  className={`group flex flex-1 cursor-pointer flex-col items-center gap-1 rounded-lg p-1 transition-colors ${
                    isSelected ? 'bg-[#F3F1EC]' : 'hover:bg-[#FAF9F5]'
                  }`}
                >
                  <div className="flex h-14 w-full max-w-[24px] items-end justify-center">
                    <div
                      className={`w-full rounded-t-md transition-all duration-200 ${
                        isSelected
                          ? 'bg-[#0D0444]'
                          : 'bg-[#1D117A]/60 group-hover:bg-[#0E6E68]'
                      }`}
                      style={{ height: `${barH}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-semibold text-[#475569] tabular-nums">
                    {pt.day} {pt.date}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Live Occupancy Room Grid */}
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-4 shadow-[0_1px_3px_rgba(13,4,68,0.04)] xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-[#0D0444]">
                Live Occupancy{' '}
                <span className="text-xs font-normal text-[#64748B] tabular-nums">
                  {occupiedCount}/{rooms.length} occupied
                </span>
              </h4>
              <p className="text-[11px] text-[#64748B]">Click a room to view details</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rooms')}
              className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-[#0E6E68] hover:underline whitespace-nowrap"
            >
              <span>Manage Rooms</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
            {[
              { id: 'ALL' as const, label: `All ${rooms.length}` },
              { id: 'READY' as const, label: `Ready ${readyCount}` },
              { id: 'OCCUPIED' as const, label: `Occupied ${occupiedCount}` },
              { id: 'CLEANING' as const, label: `Cleaning ${cleaningCount}` },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setRoomFilter(chip.id)}
                className={`cursor-pointer rounded-full px-2.5 py-1 font-semibold transition-colors ${
                  roomFilter === chip.id
                    ? 'bg-[#0D0444] text-white'
                    : 'bg-[#F3F1EC] text-[#475569] hover:bg-[#E7E3D9]'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {filteredRooms.map((room) => {
              const badgeStyle =
                room.status === 'READY'
                  ? 'border-[#BCE3C8] bg-[#F2FBF5] text-[#15803D]'
                  : room.status === 'OCCUPIED'
                    ? 'border-[#FCD9A6] bg-[#FFF8EB] text-[#B45309]'
                    : 'border-[#F5C6AA] bg-[#FFF4EC] text-[#C2410C]';
              return (
                <button
                  key={room.number}
                  type="button"
                  onClick={() => {
                    onSelectRoom(room.number);
                    onNavigate('rooms');
                  }}
                  className={`cursor-pointer rounded-xl border p-2.5 text-left transition-all hover:-translate-y-0.5 hover:shadow-sm ${badgeStyle}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-sans text-sm font-bold text-[#0D0444] tabular-nums">
                      Rm {room.number}
                    </span>
                    <span className="text-[10px] font-semibold">
                      {room.status === 'READY'
                        ? 'Ready'
                        : room.status === 'OCCUPIED'
                          ? 'Occupied'
                          : 'Needs Clean'}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#475569]">{room.category}</div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface FrontDeskViewProps {
  reservations: ReservationItem[];
  onCheckIn: (code: string) => void;
  onCheckOut: (code: string) => void;
  globalSearch: string;
}

export function FrontDeskView({
  reservations,
  onCheckIn,
  onCheckOut,
  globalSearch,
}: FrontDeskViewProps) {
  const [deskTab, setDeskTab] = useState<'ARRIVING' | 'CHECKOUT_DUE' | 'CHECKED_IN'>('ARRIVING');
  const [localFilter, setLocalFilter] = useState('');

  const query = (localFilter || globalSearch).trim().toLowerCase();
  const visibleRows = reservations.filter((r) => {
    const matchesTab = r.status === deskTab;
    const matchesSearch =
      !query ||
      r.guest.toLowerCase().includes(query) ||
      r.room.toLowerCase().includes(query) ||
      r.code.toLowerCase().includes(query);
    return matchesTab && matchesSearch;
  });

  const arrivalsCount = reservations.filter((r) => r.status === 'ARRIVING').length;
  const departuresCount = reservations.filter((r) => r.status === 'CHECKOUT_DUE').length;
  const inHouseCount = reservations.filter((r) => r.status === 'CHECKED_IN').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
            — OPERATIONS
          </p>
          <h3 className="text-lg font-bold text-[#0D0444]">Front Desk</h3>
          <p className="text-xs text-[#64748B]">
            Manage arrivals, departures, in-house stays, and live room readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#EAE6DD] bg-white p-1 text-xs">
            {[
              { id: 'ARRIVING' as const, label: 'Arrivals', count: arrivalsCount },
              { id: 'CHECKOUT_DUE' as const, label: 'Departures', count: departuresCount },
              { id: 'CHECKED_IN' as const, label: 'In-house', count: inHouseCount },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDeskTab(tab.id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                  deskTab === tab.id
                    ? 'bg-[#F3F1EC] text-[#0D0444] shadow-2xs'
                    : 'text-[#64748B] hover:text-[#0D0444]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="rounded-md bg-[#E6F4F2] px-1.5 py-0.5 text-[10px] font-bold text-[#0E6E68] tabular-nums">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
          <input
            type="search"
            value={localFilter}
            onChange={(e) => setLocalFilter(e.target.value)}
            placeholder="Filter guest, room, or code..."
            className="min-h-[36px] rounded-xl border border-[#E2DDD3] bg-white px-3 text-xs text-[#0D0444] placeholder:text-[#94A3B8] focus:border-[#0E6E68] focus:outline-none"
          />
        </div>
      </div>

      <div className="rounded-xl border border-[#EAE6DD] bg-white divide-y divide-[#F0ECE4]">
        {visibleRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            No matching guests in this queue. Try switching tabs or clearing your filter.
          </div>
        ) : (
          visibleRows.map((row) => (
            <div
              key={row.code}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#0E6E68] tabular-nums">
                    {row.code}
                  </span>
                  <span className="text-sm font-bold text-[#0D0444]">{row.guest}</span>
                  <span className="text-xs text-[#64748B]">· Room {row.room} ({row.category})</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                  <span>{row.mealPlan}</span>
                  <span>·</span>
                  <span className="tabular-nums">
                    Charges: {formatKes(row.charges)} · Paid: {formatKes(row.paid)}
                  </span>
                  <span>·</span>
                  <span className="font-semibold text-[#0D0444] tabular-nums">
                    Balance: {formatKes(row.folioBalance)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {row.status === 'ARRIVING' && (
                  <button
                    type="button"
                    onClick={() => onCheckIn(row.code)}
                    className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#0E6E68] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#168C83]"
                  >
                    <span>Check In Guest</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {row.status === 'CHECKOUT_DUE' && (
                  <button
                    type="button"
                    onClick={() => onCheckOut(row.code)}
                    className="inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg bg-[#0D0444] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E146B]"
                  >
                    <span>Complete Checkout</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                {row.status === 'CHECKED_IN' && (
                  <span className="rounded-lg bg-[#E6F4F2] px-3 py-1.5 text-xs font-semibold text-[#0E6E68]">
                    In-house · Folio Active
                  </span>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function ReservationsCalendarView({
  reservations,
}: {
  reservations: ReservationItem[];
}) {
  const [selectedCode, setSelectedCode] = useState<string>(reservations[0].code);
  const selected = reservations.find((r) => r.code === selectedCode) ?? reservations[0];

  const calendarRooms = ['24', '40', '34', '37', '22', '51'];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
            — OPERATIONS
          </p>
          <h3 className="text-lg font-bold text-[#0D0444]">Reservations Calendar</h3>
        </div>
        <span className="text-xs text-[#64748B]">Click any stay bar to inspect guest details</span>
      </div>

      {/* Matches Screenshot 5 Deep Indigo Weekly Room Grid */}
      <div className="overflow-x-auto rounded-xl border border-[#EAE6DD] bg-white shadow-sm">
        <table className="w-full min-w-[600px] border-collapse text-left text-xs">
          <thead>
            <tr className="bg-[#0D0444] text-white">
              <th className="w-28 px-3 py-2.5 font-semibold uppercase tracking-wide text-[11px]">
                Room
              </th>
              {calendarDays.map((d) => (
                <th key={d.label} className="px-2 py-2 text-center font-semibold">
                  <div className="text-[10px] text-white/70">{d.label}</div>
                  <div className="text-xs font-bold tabular-nums">{d.num}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFECE6]">
            {calendarRooms.map((roomNum) => {
              const booking = reservations.find((r) => r.room === roomNum);
              return (
                <tr key={roomNum} className="hover:bg-[#FAF9F5]">
                  <td className="border-r border-[#EFECE6] px-3 py-3">
                    <div className="font-bold text-[#0D0444] tabular-nums">{roomNum}</div>
                    <div className="text-[11px] text-[#64748B]">
                      {booking?.category ?? 'Standard'}
                    </div>
                  </td>
                  {calendarDays.map((d, dayIdx) => {
                    const isBooked =
                      booking &&
                      dayIdx >= booking.startDayIdx &&
                      dayIdx < booking.startDayIdx + booking.spanDays;
                    const isStart = booking && dayIdx === booking.startDayIdx;
                    return (
                      <td key={d.label} className="border-r border-[#F5F3EE] p-1 text-center">
                        {isBooked ? (
                          <button
                            type="button"
                            onClick={() => setSelectedCode(booking.code)}
                            className={`w-full cursor-pointer rounded-md px-1.5 py-1.5 text-[10px] font-semibold text-white transition-transform hover:scale-[1.02] ${
                              booking.status === 'CHECKED_IN'
                                ? 'bg-[#0E6E68]'
                                : booking.status === 'CHECKOUT_DUE'
                                  ? 'bg-[#C49A55]'
                                  : 'bg-[#1D117A]'
                            }`}
                          >
                            {isStart ? booking.guest.split(' ')[0] : 'Stay'}
                          </button>
                        ) : (
                          <span className="text-[10px] text-[#CBD5E1]">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAE6DD] bg-white px-4 py-3 text-xs">
        <div>
          <span className="font-mono font-bold text-[#0E6E68]">{selected.code}</span>
          <span className="mx-2 text-[#CBD5E1]">·</span>
          <span className="font-semibold text-[#0D0444]">{selected.guest}</span>
          <span className="mx-2 text-[#CBD5E1]">·</span>
          <span className="text-[#64748B]">
            Room {selected.room} ({selected.mealPlan})
          </span>
        </div>
        <span className="font-semibold text-[#0D0444] tabular-nums">
          Balance: {formatKes(selected.folioBalance)}
        </span>
      </div>
    </div>
  );
}

export function RoomsGridView({
  rooms,
  selectedRoomNum,
  onCycleRoomStatus,
}: {
  rooms: RoomRecord[];
  selectedRoomNum: string | null;
  onCycleRoomStatus: (roomNum: string) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
            — OPERATIONS
          </p>
          <h3 className="text-lg font-bold text-[#0D0444]">Rooms</h3>
        </div>
        <span className="text-xs text-[#64748B]">
          Click “Cycle status” on any room card to test live updates
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {rooms.slice(0, 8).map((room) => {
          const isHighlighted = room.number === selectedRoomNum;
          const badge =
            room.status === 'READY'
              ? { label: 'AVAILABLE', cls: 'bg-[#E8F8EE] text-[#15803D] border-[#BBE7CB]' }
              : room.status === 'OCCUPIED'
                ? { label: 'OCCUPIED', cls: 'bg-[#FEF3C7] text-[#B45309] border-[#FCD34D]' }
                : room.status === 'CLEANING'
                  ? { label: 'CLEANING', cls: 'bg-[#E0F2FE] text-[#0369A1] border-[#BAE6FD]' }
                  : { label: 'DIRTY', cls: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]' };

          return (
            <div
              key={room.number}
              className={`rounded-xl border bg-white p-3.5 transition-all ${
                isHighlighted
                  ? 'border-[#0E6E68] ring-2 ring-[#0E6E68]/20'
                  : 'border-[#EAE6DD]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[10px] font-semibold tracking-wide text-[#64748B] uppercase">
                    Room
                  </div>
                  <div className="font-sans text-xl font-bold text-[#0D0444] tabular-nums">
                    {room.number}
                  </div>
                </div>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                >
                  {badge.label}
                </span>
              </div>

              <div className="mt-2 text-xs text-[#475569]">{room.category}</div>
              <div className="mt-3 flex items-center justify-between border-t border-[#F1EFE9] pt-2.5 text-[11px]">
                <span className="text-[#64748B]">{room.floor}</span>
                <button
                  type="button"
                  onClick={() => onCycleRoomStatus(room.number)}
                  className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#0E6E68] hover:underline"
                >
                  <span>Cycle status</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const hkColumns: Array<{ stage: HousekeepingStage; title: string }> = [
  { stage: 'NEEDS_CLEANING', title: 'Needs Cleaning' },
  { stage: 'IN_PROGRESS', title: 'Cleaning in Progress' },
  { stage: 'READY_FOR_INSPECTION', title: 'Ready for Inspection' },
  { stage: 'READY', title: 'Ready Rooms' },
];

export function HousekeepingBoardView({
  tasks,
  onMoveStage,
}: {
  tasks: HousekeepingTask[];
  onMoveStage: (id: string, next: HousekeepingStage) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
            — OPERATIONS
          </p>
          <h3 className="text-lg font-bold text-[#0D0444]">Housekeeping 4-Stage Board</h3>
        </div>
        <span className="text-xs text-[#64748B]">
          Move rooms between stages just like on shift
        </span>
      </div>

      {/* Matches Screenshot 8 Kanban Board */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {hkColumns.map((col) => {
          const colTasks = tasks.filter((t) => t.stage === col.stage);
          return (
            <div
              key={col.stage}
              className="rounded-xl border border-[#EAE6DD] bg-[#F7F5F0] p-3"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0D0444]">{col.title}</span>
                <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-[#64748B] tabular-nums shadow-2xs">
                  {colTasks.length}
                </span>
              </div>

              <div className="space-y-2.5">
                {colTasks.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#DCD7CC] py-6 text-center text-[11px] text-[#94A3B8]">
                    No rooms here
                  </div>
                ) : (
                  colTasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-xl border border-[#EAE6DD] bg-white p-3 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-sm font-bold text-[#0D0444] tabular-nums">
                          Room {task.room}
                        </span>
                        <span className="rounded-full bg-[#FEF3EE] px-2 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                          {task.priority}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B]">{task.category}</div>
                      <div className="mt-2 text-[11px] font-medium text-[#475569]">
                        Staff: {task.assignee}
                      </div>

                      <select
                        aria-label={`Move Room ${task.room} stage`}
                        value={task.stage}
                        onChange={(e) => onMoveStage(task.id, e.target.value as HousekeepingStage)}
                        className="mt-2.5 w-full cursor-pointer rounded-lg border border-[#E2DDD3] bg-[#FAF9F5] px-2.5 py-1.5 text-[11px] font-medium text-[#0D0444] focus:border-[#0E6E68] focus:outline-none"
                      >
                        <option value="NEEDS_CLEANING">Move to: Needs Cleaning</option>
                        <option value="IN_PROGRESS">Move to: Cleaning</option>
                        <option value="READY_FOR_INSPECTION">Move to: Ready for Inspection</option>
                        <option value="READY">Move to: Ready Rooms</option>
                      </select>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function GuestsView({
  reservations,
  globalSearch,
}: {
  reservations: ReservationItem[];
  globalSearch: string;
}) {
  const q = globalSearch.trim().toLowerCase();
  const rows = reservations.filter(
    (r) => !q || r.guest.toLowerCase().includes(q) || r.room.toLowerCase().includes(q)
  );

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
          — OPERATIONS
        </p>
        <h3 className="text-lg font-bold text-[#0D0444]">Guests Directory</h3>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#EAE6DD] bg-white">
        <table className="w-full min-w-[460px] text-left text-xs">
          <thead>
            <tr className="border-b border-[#EFECE6] text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
              <th className="px-4 py-3">Guest</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Room</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F1EC]">
            {rows.map((r) => (
              <tr key={r.code} className="hover:bg-[#FAF9F5]">
                <td className="px-4 py-3 font-semibold text-[#0D0444]">{r.guest}</td>
                <td className="px-4 py-3 font-mono text-[#475569] tabular-nums">{r.phone}</td>
                <td className="px-4 py-3 font-mono text-[#0D0444] tabular-nums">{r.room}</td>
                <td className="px-4 py-3 text-[11px] font-semibold text-[#0E6E68]">
                  {r.status.replace('_', ' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MaintenanceView() {
  const columns = [
    { title: 'Open', count: 1, items: [{ room: 'Room 12', note: 'Shower mixer inspection', priority: 'Urgent' }] },
    { title: 'In Progress', count: 1, items: [{ room: 'Room 36', note: 'AC thermostat calibration', priority: 'Normal' }] },
    { title: 'Waiting Parts', count: 0, items: [] },
    { title: 'Completed', count: 1, items: [{ room: 'Room 10', note: 'Inspection defect resolved', priority: 'Normal' }] },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
            — OPERATIONS
          </p>
          <h3 className="text-lg font-bold text-[#0D0444]">Maintenance</h3>
          <p className="text-xs text-[#64748B]">Track repair and upkeep tickets by room.</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6E68] px-3 py-1.5 text-xs font-semibold text-white">
          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
          <span>4-Stage Ticket Flow</span>
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {columns.map((col) => (
          <div key={col.title} className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold text-[#0D0444]">{col.title}</span>
              <span className="rounded-md bg-[#F3F1EC] px-2 py-0.5 text-[11px] font-bold text-[#64748B] tabular-nums">
                {col.count}
              </span>
            </div>
            {col.items.length === 0 ? (
              <div className="rounded-lg border border-dashed border-[#E2DDD3] py-6 text-center text-[11px] text-[#94A3B8]">
                Nothing here.
              </div>
            ) : (
              col.items.map((ticket) => (
                <div key={ticket.room} className="rounded-xl border border-[#EAE6DD] bg-[#FAF9F5] p-3">
                  <div className="text-xs font-bold text-[#0D0444]">{ticket.room}</div>
                  <div className="mt-0.5 text-[11px] text-[#475569]">{ticket.note}</div>
                  <span className="mt-2 inline-block rounded-md bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C]">
                    {ticket.priority}
                  </span>
                </div>
              ))
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
