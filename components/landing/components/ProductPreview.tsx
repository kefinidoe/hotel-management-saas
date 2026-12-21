import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  BedDouble,
  Bell,
  Boxes,
  Building2,
  CalendarDays,
  ClipboardCheck,
  CreditCard,
  FileText,
  LayoutDashboard,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Users,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import {
  AuditTrailView,
  ExpensesView,
  InventoryView,
  PricingView,
  ReportsView,
  RestaurantPOSView,
  StaffView,
} from './preview/RevenueAdminScreens';
import {
  DashboardView,
  FrontDeskView,
  GuestsView,
  HousekeepingBoardView,
  MaintenanceView,
  ReservationsCalendarView,
  RoomsGridView,
} from './preview/OperationsScreens';
import {
  HousekeepingStage,
  HousekeepingTask,
  initialHousekeepingTasks,
  initialPOSActivity,
  initialReservations,
  initialRooms,
  inventoryItems,
  POSActivityRecord,
  ReservationItem,
  RoomRecord,
  RoomStatus,
  SaaSRouteId,
  sidebarGroups,
} from './preview/previewData';

const routeIcons: Record<SaaSRouteId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  'front-desk': Users,
  reservations: CalendarDays,
  rooms: BedDouble,
  guests: ClipboardCheck,
  housekeeping: Sparkles,
  maintenance: Wrench,
  restaurant: UtensilsCrossed,
  inventory: Boxes,
  expenses: CreditCard,
  reports: BarChart3,
  staff: Users,
  pricing: Tag,
  audit: FileText,
};

const roomStatusCycle: RoomStatus[] = ['READY', 'OCCUPIED', 'CLEANING', 'DIRTY'];

export function ProductPreview() {
  const previewTopRef = useRef<HTMLDivElement>(null);
  const alertsContainerRef = useRef<HTMLDivElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const [activeRoute, setActiveRoute] = useState<SaaSRouteId>('dashboard');
  const [globalSearch, setGlobalSearch] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [showAlerts, setShowAlerts] = useState(false);
  const [rooms, setRooms] = useState<RoomRecord[]>(initialRooms);
  const [reservations, setReservations] = useState<ReservationItem[]>(initialReservations);
  const [tasks, setTasks] = useState<HousekeepingTask[]>(initialHousekeepingTasks);
  const [posActivity, setPosActivity] = useState<POSActivityRecord[]>(initialPOSActivity);
  const [selectedRoomNum, setSelectedRoomNum] = useState<string | null>(null);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (alertsContainerRef.current && !alertsContainerRef.current.contains(target)) {
        setShowAlerts(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(target)) {
        setIsSearchOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setShowAlerts(false);
        setIsSearchOpen(false);
      }
    }

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const searchResults = useMemo(() => {
    interface SearchResultItem {
      id: string;
      title: string;
      meta: string;
      route: SaaSRouteId;
      roomNumber?: string;
    }

    const q = globalSearch.trim().toLowerCase();
    if (!q) return [] as SearchResultItem[];

    const matchedReservations: SearchResultItem[] = reservations
      .filter(
        (r) =>
          r.guest.toLowerCase().includes(q) ||
          r.code.toLowerCase().includes(q) ||
          r.room.toLowerCase().includes(q)
      )
      .slice(0, 3)
      .map((r) => ({
        id: `res-${r.code}`,
        title: `${r.guest} · Room ${r.room}`,
        meta: `${r.code} · Front Desk`,
        route: 'front-desk',
      }));

    const matchedRooms: SearchResultItem[] = rooms
      .filter(
        (rm) =>
          rm.number.toLowerCase().includes(q) ||
          rm.category.toLowerCase().includes(q) ||
          `room ${rm.number}`.includes(q)
      )
      .slice(0, 2)
      .map((rm) => ({
        id: `room-${rm.number}`,
        title: `Room ${rm.number} · ${rm.category}`,
        meta: `${rm.status} · Rooms`,
        route: 'rooms',
        roomNumber: rm.number,
      }));

    const matchedInventory: SearchResultItem[] = inventoryItems
      .filter((item) => item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q))
      .slice(0, 2)
      .map((item) => ({
        id: `inv-${item.sku}`,
        title: item.name,
        meta: `${item.status} · Inventory`,
        route: 'inventory',
      }));

    return [...matchedReservations, ...matchedRooms, ...matchedInventory];
  }, [globalSearch, reservations, rooms]);

  function navigateTo(route: SaaSRouteId) {
    setActiveRoute(route);
    setShowAlerts(false);
    setIsSearchOpen(false);
  }

  function handleCheckIn(code: string) {
    const target = reservations.find((r) => r.code === code);
    if (!target) return;

    setReservations((prev) =>
      prev.map((r) => (r.code === code ? { ...r, status: 'CHECKED_IN' } : r))
    );
    setRooms((prev) =>
      prev.map((rm) => (rm.number === target.room ? { ...rm, status: 'OCCUPIED' } : rm))
    );
  }

  function handleCheckOut(code: string) {
    const target = reservations.find((r) => r.code === code);
    if (!target) return;

    setReservations((prev) =>
      prev.map((r) => (r.code === code ? { ...r, status: 'CHECKED_OUT' } : r))
    );
    setRooms((prev) =>
      prev.map((rm) => (rm.number === target.room ? { ...rm, status: 'DIRTY' } : rm))
    );
    setTasks((prev) => {
      const exists = prev.some((t) => t.room === target.room);
      if (exists) {
        return prev.map((t) =>
          t.room === target.room ? { ...t, stage: 'NEEDS_CLEANING', assignee: 'Unassigned' } : t
        );
      }
      return [
        {
          id: `hk-${target.room}`,
          room: target.room,
          category: target.category,
          stage: 'NEEDS_CLEANING',
          assignee: 'Post-checkout auto-queue',
          priority: 'Rush',
        },
        ...prev,
      ];
    });
  }

  function handleCycleRoomStatus(roomNum: string) {
    setRooms((prev) =>
      prev.map((rm) => {
        if (rm.number !== roomNum) return rm;
        const idx = roomStatusCycle.indexOf(rm.status);
        const nextStatus = roomStatusCycle[(idx + 1) % roomStatusCycle.length];
        return { ...rm, status: nextStatus };
      })
    );
  }

  function handleMoveHousekeepingStage(id: string, nextStage: HousekeepingStage) {
    const moved = tasks.find((t) => t.id === id);
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, stage: nextStage } : t)));
    if (moved) {
      const mappedRoomStatus: RoomStatus =
        nextStage === 'READY'
          ? 'READY'
          : nextStage === 'NEEDS_CLEANING'
            ? 'DIRTY'
            : 'CLEANING';
      setRooms((prev) =>
        prev.map((rm) => (rm.number === moved.room ? { ...rm, status: mappedRoomStatus } : rm))
      );
    }
  }

  function handleCompletePOSOrder(
    title: string,
    amount: number,
    channel: string,
    chargeToRoom: boolean
  ) {
    setPosActivity((prev) => [
      {
        id: `ord-${Date.now()}`,
        title,
        channel,
        amount,
        time: 'Just now',
        status: chargeToRoom ? 'Posted to Folio' : 'Paid',
      },
      ...prev,
    ]);

    if (chargeToRoom) {
      const match = channel.match(/Room (\d+)/);
      const roomNum = match?.[1];
      if (roomNum) {
        setReservations((prev) =>
          prev.map((r) =>
            r.room === roomNum
              ? { ...r, charges: r.charges + amount, folioBalance: r.folioBalance + amount }
              : r
          )
        );
      }
    }
  }

  function handleResetDemo() {
    setRooms(initialRooms);
    setReservations(initialReservations);
    setTasks(initialHousekeepingTasks);
    setPosActivity(initialPOSActivity);
    setGlobalSearch('');
    setSelectedRoomNum(null);
    setActiveRoute('dashboard');
  }

  const allRoutes = sidebarGroups.flatMap((g) => g.items);

  return (
    <div ref={previewTopRef} className="relative mx-auto w-full min-w-0 scroll-mt-24">
      {/* Authentic Imarisha Lodge System Live SaaS Application Frame */}
      <div className="overflow-hidden rounded-2xl border border-white/25 bg-[#FAF9F5] text-[#1E293B] shadow-[0_32px_90px_-18px_rgba(0,0,0,0.75)]">
        {/* Mobile & Tablet Horizontal Module Switcher (Dark Midnight Indigo matching SaaS Sidebar) */}
        <div className="border-b border-white/10 bg-[#0D0444] px-3 py-2.5 text-white lg:hidden">
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white/15 text-[#D7BA83]">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="text-xs font-bold tracking-tight">DEMO HOTEL · WORKSPACE</span>
            </div>
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium text-white/85 hover:bg-white/20"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
          <div
            role="tablist"
            aria-label="Imarisha Lodge System software modules"
            className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
          >
            {allRoutes.map((item) => {
              const Icon = routeIcons[item.id];
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  id={`saas-mobile-tab-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="saas-workspace-panel"
                  onClick={() => navigateTo(item.id)}
                  className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border border-[#C49A55]/70 bg-white/15 text-white'
                      : 'text-white/75 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Desktop Layout: Indigo Sidebar + Warm Off-White Main Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Indigo Workspace Sidebar (matches Screenshot 1–21) */}
          <aside className="hidden lg:flex lg:col-span-3 xl:col-span-2 flex-col justify-between bg-[#0D0444] p-3 text-white">
            <div>
              {/* Property Workspace Identity */}
              <div className="mb-3 flex items-center gap-2.5 border-b border-white/10 px-2 pb-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#C49A55]/40 bg-white/10 text-[#D7BA83]">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold tracking-tight text-white">
                    DEMO HOTEL
                  </div>
                  <div className="text-[9px] font-semibold tracking-widest text-white/55 uppercase">
                    Hotel Workspace
                  </div>
                </div>
              </div>

              {/* Grouped Navigation Matching Exact Real App Sections */}
              <nav aria-label="Workspace modules" className="space-y-3">
                {sidebarGroups.map((group) => (
                  <div key={group.title}>
                    <div className="px-2 pb-1 text-[9px] font-semibold tracking-wider text-white/45 uppercase">
                      {group.title}
                    </div>
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const Icon = routeIcons[item.id];
                        const isSelected = activeRoute === item.id;
                        return (
                          <button
                            key={item.id}
                            id={`saas-tab-${item.id}`}
                            type="button"
                            aria-current={isSelected ? 'page' : undefined}
                            onClick={() => navigateTo(item.id)}
                            className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-all whitespace-nowrap ${
                              isSelected
                                ? 'border border-[#C49A55]/60 bg-white/10 font-semibold text-white'
                                : 'border border-transparent text-white/75 hover:bg-white/8 hover:text-white'
                            }`}
                          >
                            <Icon
                              className={`h-3.5 w-3.5 shrink-0 ${
                                isSelected ? 'text-[#D7BA83]' : 'text-white/65'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </nav>
            </div>

            <div className="mt-4 border-t border-white/10 pt-2.5">
              <button
                type="button"
                onClick={handleResetDemo}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-white/70 transition-colors hover:bg-white/10 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Reset sample data</span>
              </button>
            </div>
          </aside>

          {/* Right Workspace Canvas */}
          <div className="flex min-w-0 flex-col bg-[#FAF9F5] lg:col-span-9 xl:col-span-10">
            {/* Top Search & Property Owner Header Bar (matches Screenshots 1–21) */}
            <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE6DD] bg-white px-4 py-2.5 sm:px-5">
              <div ref={searchContainerRef} className="relative flex-1 min-w-[200px] max-w-sm">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={globalSearch}
                  onFocus={() => setIsSearchOpen(true)}
                  onChange={(e) => {
                    setGlobalSearch(e.target.value);
                    setIsSearchOpen(true);
                  }}
                  placeholder="Search guests, reservations, rooms..."
                  aria-label="Search interactive demo"
                  className="w-full rounded-xl border border-[#E6E2D8] bg-[#FAF9F5] py-1.5 pr-3 pl-8 text-xs text-[#0D0444] placeholder:text-[#94A3B8] focus:border-[#0E6E68] focus:bg-white focus:outline-none"
                />

                {isSearchOpen && globalSearch.trim() !== '' && (
                  <div className="absolute right-0 left-0 z-30 mt-1.5 overflow-hidden rounded-xl border border-[#EAE6DD] bg-white shadow-lg">
                    {searchResults.length === 0 ? (
                      <div className="px-3.5 py-2.5 text-[11px] text-[#64748B]">
                        No matching guests, rooms, or stock items found.
                      </div>
                    ) : (
                      <ul className="divide-y divide-[#F3F1EC]">
                        {searchResults.map((res) => (
                          <li key={res.id}>
                            <button
                              type="button"
                              onClick={() => {
                                if ('roomNumber' in res && res.roomNumber) {
                                  setSelectedRoomNum(res.roomNumber);
                                }
                                navigateTo(res.route);
                              }}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2 text-left text-xs transition-colors hover:bg-[#FAF9F5]"
                            >
                              <span className="truncate font-semibold text-[#0D0444]">
                                {res.title}
                              </span>
                              <span className="shrink-0 text-[10px] font-medium text-[#0E6E68]">
                                {res.meta}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div ref={alertsContainerRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setShowAlerts((prev) => !prev)}
                    aria-label="Toggle workspace alerts"
                    aria-expanded={showAlerts}
                    className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[#475569] transition-colors hover:bg-[#F3F1EC] hover:text-[#0D0444]"
                  >
                    <Bell className="h-4 w-4" aria-hidden="true" />
                    <span className="absolute -top-0.5 -right-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#DC2626] text-[9px] font-bold text-white tabular-nums">
                      2
                    </span>
                  </button>

                  {showAlerts && (
                    <div className="absolute right-0 z-20 mt-2 w-64 rounded-xl border border-[#EAE6DD] bg-white p-3 text-xs shadow-lg">
                      <div className="font-bold text-[#0D0444]">Workspace Alerts</div>
                      <button
                        type="button"
                        onClick={() => navigateTo('inventory')}
                        className="mt-2 block w-full cursor-pointer rounded-lg bg-[#FEF2F2] p-2 text-left text-[11px] text-[#991B1B] hover:bg-[#FEE2E2]"
                      >
                        Delmonte Mango Juice is Critical (1.00 L left) →
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateTo('housekeeping')}
                        className="mt-1.5 block w-full cursor-pointer rounded-lg bg-[#FFFBEB] p-2 text-left text-[11px] text-[#92400E] hover:bg-[#FEF3C7]"
                      >
                        Room 12 &amp; Room 36 need cleaning →
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 border-l border-[#EAE6DD] pl-3">
                  <div className="hidden text-right sm:block">
                    <div className="text-xs font-bold leading-tight text-[#0D0444]">
                      DEMO Hotel
                    </div>
                    <div className="text-[10px] text-[#64748B]">Hotel Owner</div>
                  </div>
                  <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0D0444] text-xs font-bold text-[#D7BA83]">
                    DH
                  </div>
                </div>
              </div>
            </div>

            {/* Active Interactive Workspace Viewport */}
            <div id="saas-workspace-panel" className="min-h-[420px] p-4 sm:p-5">
              {activeRoute === 'dashboard' && (
                <DashboardView
                  rooms={rooms}
                  reservations={reservations}
                  onNavigate={navigateTo}
                  onSelectRoom={(num) => setSelectedRoomNum(num)}
                />
              )}
              {activeRoute === 'front-desk' && (
                <FrontDeskView
                  reservations={reservations}
                  onCheckIn={handleCheckIn}
                  onCheckOut={handleCheckOut}
                  globalSearch={globalSearch}
                />
              )}
              {activeRoute === 'reservations' && (
                <ReservationsCalendarView reservations={reservations} />
              )}
              {activeRoute === 'rooms' && (
                <RoomsGridView
                  rooms={rooms}
                  selectedRoomNum={selectedRoomNum}
                  onCycleRoomStatus={handleCycleRoomStatus}
                />
              )}
              {activeRoute === 'guests' && (
                <GuestsView reservations={reservations} globalSearch={globalSearch} />
              )}
              {activeRoute === 'housekeeping' && (
                <HousekeepingBoardView
                  tasks={tasks}
                  onMoveStage={handleMoveHousekeepingStage}
                />
              )}
              {activeRoute === 'maintenance' && <MaintenanceView />}
              {activeRoute === 'restaurant' && (
                <RestaurantPOSView
                  activity={posActivity}
                  onCompleteOrder={handleCompletePOSOrder}
                />
              )}
              {activeRoute === 'inventory' && <InventoryView globalSearch={globalSearch} />}
              {activeRoute === 'expenses' && <ExpensesView />}
              {activeRoute === 'reports' && <ReportsView />}
              {activeRoute === 'staff' && <StaffView />}
              {activeRoute === 'pricing' && <PricingView />}
              {activeRoute === 'audit' && <AuditTrailView />}
            </div>
          </div>
        </div>
      </div>

      <p className="mt-3.5 text-center text-xs text-white/75">
        Interactive product preview modeled after the live Imarisha Lodge System workspace — try checking
        in a guest, moving housekeeping rooms, or ringing up a restaurant order.
      </p>
    </div>
  );
}
