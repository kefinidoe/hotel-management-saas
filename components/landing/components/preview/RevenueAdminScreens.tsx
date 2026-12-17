import { useState } from 'react';
import {
  Check,
  Plus,
  Receipt,
  ShoppingCart,
  UtensilsCrossed,
} from 'lucide-react';
import {
  auditEntries,
  formatKes,
  inventoryItems,
  POSActivityRecord,
  posMenuItems,
  revenueBars7d,
  staffMembers,
} from './previewData';

export function RestaurantPOSView({
  activity,
  onCompleteOrder,
}: {
  activity: POSActivityRecord[];
  onCompleteOrder: (itemTitle: string, amount: number, channel: string, chargeToRoom: boolean) => void;
}) {
  const [category, setCategory] = useState<'Lunch' | 'Breakfast' | 'Drinks'>('Lunch');
  const [cart, setCart] = useState<Record<string, number>>({ 'pos-tilapia': 1 });
  const [chargeMode, setChargeMode] = useState<'Charge to Room' | 'Pay Now'>('Charge to Room');
  const [selectedRoom, setSelectedRoom] = useState('Room 24 · Grace Wanjiku');

  const visibleItems = posMenuItems.filter((item) => item.category === category);
  const cartEntries = Object.entries(cart)
    .filter(([, qty]) => qty > 0)
    .map(([id, qty]) => {
      const item = posMenuItems.find((m) => m.id === id);
      return item ? { ...item, qty } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const subtotal = cartEntries.reduce((sum, entry) => sum + entry.price * entry.qty, 0);

  function addItem(id: string) {
    setCart((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
  }

  function submitOrder() {
    if (subtotal === 0) return;
    const summary = cartEntries.map((c) => `${c.name}${c.qty > 1 ? ` × ${c.qty}` : ''}`).join(', ');
    onCompleteOrder(
      `Restaurant — ${summary}`,
      subtotal,
      chargeMode === 'Charge to Room' ? selectedRoom : 'Counter Sale · Walk-in Guest',
      chargeMode === 'Charge to Room'
    );
    setCart({});
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-bold text-[#0D0444]">Restaurant POS</h3>
        <p className="text-xs text-[#64748B]">
          Tap menu items to build an order, then post to a guest folio or record instant counter payment.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Menu Category Tabs + Clickable Dish Cards (matches Screenshot 10) */}
        <div className="space-y-3 lg:col-span-7">
          <div className="inline-flex rounded-xl border border-[#EAE6DD] bg-white p-1 text-xs">
            {(['Lunch', 'Breakfast', 'Drinks'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`cursor-pointer rounded-lg px-3.5 py-1.5 font-semibold transition-colors ${
                  category === cat
                    ? 'bg-[#0E6E68] text-white'
                    : 'text-[#475569] hover:text-[#0D0444]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {visibleItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => addItem(item.id)}
                className="group flex cursor-pointer items-center justify-between rounded-xl border border-[#EAE6DD] bg-white p-3.5 text-left transition-all hover:border-[#0E6E68] hover:shadow-sm"
              >
                <div>
                  <div className="text-sm font-bold text-[#0D0444]">{item.name}</div>
                  <div className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
                    {formatKes(item.price)} · Recipe synced
                  </div>
                </div>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#E6F4F2] text-[#0E6E68] transition-colors group-hover:bg-[#0E6E68] group-hover:text-white">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            ))}
          </div>

          {/* Recent Restaurant Activity */}
          <div className="rounded-xl border border-[#EAE6DD] bg-white p-4">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-[#0D0444]">
              <UtensilsCrossed className="h-3.5 w-3.5 text-[#0E6E68]" aria-hidden="true" />
              <span>Recent Restaurant Activity</span>
            </div>
            <div className="divide-y divide-[#F3F1EC]">
              {activity.slice(0, 4).map((act) => (
                <div key={act.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#0D0444]">{act.title}</div>
                    <div className="text-[11px] text-[#64748B]">
                      {act.channel} · {act.time}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-[#0D0444] tabular-nums">
                      {act.amount.toLocaleString('en-US')}
                    </div>
                    <div className="text-[10px] font-semibold text-[#0E6E68]">{act.status}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Order Cart + Charge to Room / Pay Now (matches Screenshot 10–11) */}
        <div className="space-y-3 lg:col-span-5">
          <div className="rounded-xl border border-[#EAE6DD] bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0D0444]">
                <ShoppingCart className="h-4 w-4 text-[#0E6E68]" aria-hidden="true" />
                <span>Order</span>
              </div>
              {cartEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart({})}
                  className="cursor-pointer text-[11px] font-medium text-[#64748B] hover:text-[#0D0444]"
                >
                  Clear
                </button>
              )}
            </div>

            {cartEntries.length === 0 ? (
              <p className="mt-2 text-xs text-[#64748B]">Tap any menu item to add it here.</p>
            ) : (
              <div className="mt-2.5 space-y-1.5 border-b border-[#EFECE6] pb-2.5 text-xs">
                {cartEntries.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between">
                    <span className="text-[#0D0444]">
                      {entry.name} × {entry.qty}
                    </span>
                    <span className="font-mono font-semibold text-[#0D0444] tabular-nums">
                      {formatKes(entry.price * entry.qty)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 rounded-xl bg-[#FAF9F5] p-3 text-xs">
              <div className="flex items-center justify-between text-[#64748B]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatKes(subtotal)}</span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-sm font-bold text-[#0D0444]">
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatKes(subtotal)}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#EAE6DD] bg-white p-4 space-y-3">
            <div className="grid grid-cols-2 rounded-xl bg-[#F3F1EC] p-1 text-xs">
              {(['Charge to Room', 'Pay Now'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setChargeMode(mode)}
                  className={`cursor-pointer rounded-lg py-2 font-semibold transition-colors ${
                    chargeMode === mode
                      ? 'bg-[#0E6E68] text-white'
                      : 'text-[#475569] hover:text-[#0D0444]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            {chargeMode === 'Charge to Room' && (
              <select
                aria-label="Target room folio"
                value={selectedRoom}
                onChange={(e) => setSelectedRoom(e.target.value)}
                className="w-full cursor-pointer rounded-xl border border-[#E2DDD3] bg-[#FAF9F5] px-3 py-2 text-xs text-[#0D0444]"
              >
                <option>Room 24 · Grace Wanjiku</option>
                <option>Room 40 · Daniel Ochieng</option>
              </select>
            )}

            <button
              type="button"
              disabled={subtotal === 0}
              onClick={submitOrder}
              className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0E6E68] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#168C83] disabled:cursor-not-allowed disabled:bg-[#94B8B5]"
            >
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {chargeMode === 'Charge to Room'
                  ? `Post to Room · ${formatKes(subtotal)}`
                  : `Record Sale · ${formatKes(subtotal)}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function InventoryView({ globalSearch }: { globalSearch: string }) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Critical' | 'Low Stock' | 'In Stock'>('ALL');
  const q = globalSearch.trim().toLowerCase();

  const rows = inventoryItems.filter((item) => {
    const matchesStatus = statusFilter === 'ALL' || item.status === statusFilter;
    const matchesQuery =
      !q || item.name.toLowerCase().includes(q) || item.sku.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const totalValue = inventoryItems.reduce((acc, i) => acc + i.value, 0);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-bold text-[#0D0444]">Inventory Management</h3>
        <p className="text-xs text-[#64748B]">
          Monitor stock, ingredient consumption, recipes, purchases, and kitchen usage.
        </p>
      </div>

      {/* KPI Strip matching Screenshot 12 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-xl font-bold text-[#0D0444] tabular-nums">{inventoryItems.length}</div>
          <div className="text-[11px] text-[#64748B]">Listed Inventory Items</div>
        </div>
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-xl font-bold text-[#0D0444] tabular-nums">
            {totalValue.toLocaleString('en-US')}
          </div>
          <div className="text-[11px] text-[#64748B]">Listed Stock Value (KES)</div>
        </div>
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-xl font-bold text-[#B45309] tabular-nums">2</div>
          <div className="text-[11px] text-[#64748B]">Low Stock Items</div>
        </div>
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-xl font-bold text-[#DC2626] tabular-nums">1</div>
          <div className="text-[11px] text-[#64748B]">Critical Alert</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5 text-xs">
          {(['ALL', 'Critical', 'Low Stock', 'In Stock'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                statusFilter === status
                  ? 'bg-[#0D0444] text-white'
                  : 'border border-[#EAE6DD] bg-white text-[#475569] hover:text-[#0D0444]'
              }`}
            >
              {status === 'ALL' ? 'All statuses' : status}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#EAE6DD] bg-white">
        <table className="w-full min-w-[520px] text-left text-xs">
          <thead>
            <tr className="border-b border-[#EFECE6] text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Current Stock</th>
              <th className="px-4 py-3">Reorder Level</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Stock Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F1EC]">
            {rows.map((item) => {
              const pill =
                item.status === 'Critical'
                  ? 'bg-[#FEE2E2] text-[#B91C1C]'
                  : item.status === 'Low Stock'
                    ? 'bg-[#FEF3C7] text-[#B45309]'
                    : 'bg-[#DCFCE7] text-[#15803D]';
              return (
                <tr key={item.sku} className="hover:bg-[#FAF9F5]">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-[#0D0444]">{item.name}</div>
                    <div className="font-mono text-[10px] text-[#64748B]">{item.sku}</div>
                  </td>
                  <td className="px-4 py-3 text-[#475569]">{item.category}</td>
                  <td className="px-4 py-3 font-mono text-[#0D0444] tabular-nums">{item.current}</td>
                  <td className="px-4 py-3 font-mono text-[#64748B] tabular-nums">{item.reorder}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${pill}`}>
                      {item.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-[#0D0444] tabular-nums">
                    {item.value.toLocaleString('en-US')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ReportsView() {
  const [period, setPeriod] = useState<'Last 7 Days' | 'This Month'>('Last 7 Days');
  const multiplier = period === 'This Month' ? 3.6 : 1;

  const billed = Math.round(
    revenueBars7d.reduce((acc, d) => acc + d.billed, 0) * multiplier
  );
  const netPayments = Math.round(
    revenueBars7d.reduce((acc, d) => acc + d.collected, 0) * multiplier
  );
  const approvedExpenses = Math.round(28400 * multiplier);
  const netAfterExpenses = netPayments - approvedExpenses;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
            — INSIGHTS
          </p>
          <h3 className="text-lg font-bold text-[#0D0444]">Reports</h3>
          <p className="text-xs text-[#64748B]">
            Financial performance, booking spend, restaurant revenue, and stock movement.
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {(['Last 7 Days', 'This Month'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                period === p
                  ? 'bg-[#0E6E68] text-white'
                  : 'border border-[#EAE6DD] bg-white text-[#475569] hover:text-[#0D0444]'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Matches Screenshot 15 KPI Summary Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-[10px] font-semibold text-[#64748B] uppercase">Revenue Billed</div>
          <div className="mt-1 font-sans text-lg font-bold text-[#0D0444] tabular-nums">
            {billed.toLocaleString('en-US')}
          </div>
        </div>
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-[10px] font-semibold text-[#64748B] uppercase">Net Payment Entries</div>
          <div className="mt-1 font-sans text-lg font-bold text-[#15803D] tabular-nums">
            {netPayments.toLocaleString('en-US')}
          </div>
        </div>
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-[10px] font-semibold text-[#64748B] uppercase">Approved Expenses</div>
          <div className="mt-1 font-sans text-lg font-bold text-[#DC2626] tabular-nums">
            {approvedExpenses.toLocaleString('en-US')}
          </div>
        </div>
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-[10px] font-semibold text-[#64748B] uppercase">Net Less Expenses</div>
          <div className="mt-1 font-sans text-lg font-bold text-[#15803D] tabular-nums">
            {netAfterExpenses.toLocaleString('en-US')}
          </div>
        </div>
      </div>

      {/* Matches Screenshot 16 Mix & Payment Method Breakdown */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-4">
          <div className="text-sm font-bold text-[#0D0444]">Billed Revenue Mix</div>
          <p className="text-[11px] text-[#64748B]">Charges posted inside selected period</p>
          <div className="mt-3 space-y-2.5 text-xs">
            {[
              { label: 'Room Charges', amount: Math.round(billed * 0.62), pct: 62, color: 'bg-[#0D0444]' },
              { label: 'Restaurant & POS', amount: Math.round(billed * 0.28), pct: 28, color: 'bg-[#0E6E68]' },
              { label: 'Other Services', amount: Math.round(billed * 0.1), pct: 10, color: 'bg-[#C49A55]' },
            ].map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[#475569]">{row.label}</span>
                  <span className="font-mono font-bold text-[#0D0444] tabular-nums">
                    {row.amount.toLocaleString('en-US')} ({row.pct}%)
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#F3F1EC]">
                  <div className={`h-full rounded-full ${row.color}`} style={{ width: `${row.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#EAE6DD] bg-white p-4">
          <div className="text-sm font-bold text-[#0D0444]">Net Payments by Method</div>
          <p className="text-[11px] text-[#64748B]">Recorded receipts by channel</p>
          <div className="mt-3 divide-y divide-[#F3F1EC] text-xs">
            {[
              { method: 'M-Pesa / Mobile Money', value: Math.round(netPayments * 0.48) },
              { method: 'Bank Transfer', value: Math.round(netPayments * 0.3) },
              { method: 'Cash', value: Math.round(netPayments * 0.22) },
            ].map((pm) => (
              <div key={pm.method} className="flex items-center justify-between py-2.5">
                <span className="font-medium text-[#475569]">{pm.method}</span>
                <span className="font-mono font-bold text-[#0D0444] tabular-nums">
                  {formatKes(pm.value)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ExpensesView() {
  const [laundryApproved, setLaundryApproved] = useState(false);

  const approvedTotal = laundryApproved ? 32600 : 28400;
  const pendingTotal = laundryApproved ? 0 : 4200;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
          — FINANCE
        </p>
        <h3 className="text-lg font-bold text-[#0D0444]">Expenses</h3>
        <p className="text-xs text-[#64748B]">
          Track hotel spending. Every expense requires approval before it counts as final.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-[11px] text-[#64748B]">Approved this month</div>
          <div className="mt-1 text-xl font-bold text-[#0D0444] tabular-nums">
            {formatKes(approvedTotal)}
          </div>
        </div>
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-3.5">
          <div className="text-[11px] text-[#64748B]">Pending approval</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              pendingTotal > 0 ? 'text-[#B45309]' : 'text-[#15803D]'
            }`}
          >
            {formatKes(pendingTotal)}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#EAE6DD] bg-white">
        <table className="w-full min-w-[500px] text-left text-xs">
          <thead>
            <tr className="border-b border-[#EFECE6] text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F1EC]">
            <tr>
              <td className="px-4 py-3 font-mono text-[#64748B]">Dec 16</td>
              <td className="px-4 py-3 font-medium text-[#0D0444]">Kitchen Restock</td>
              <td className="px-4 py-3 text-[#475569]">Fresh produce &amp; dairy delivery</td>
              <td className="px-4 py-3 font-semibold text-[#15803D]">Approved</td>
              <td className="px-4 py-3 text-right font-mono font-bold text-[#0D0444] tabular-nums">
                KES 14,800
              </td>
              <td className="px-4 py-3 text-right text-[11px] text-[#64748B]">Recorded</td>
            </tr>
            <tr>
              <td className="px-4 py-3 font-mono text-[#64748B]">Dec 15</td>
              <td className="px-4 py-3 font-medium text-[#0D0444]">Housekeeping</td>
              <td className="px-4 py-3 text-[#475569]">Guest bath supplies &amp; laundry</td>
              <td
                className={`px-4 py-3 font-semibold ${
                  laundryApproved ? 'text-[#15803D]' : 'text-[#B45309]'
                }`}
              >
                {laundryApproved ? 'Approved' : 'Pending'}
              </td>
              <td className="px-4 py-3 text-right font-mono font-bold text-[#0D0444] tabular-nums">
                KES 4,200
              </td>
              <td className="px-4 py-3 text-right">
                {laundryApproved ? (
                  <span className="text-[11px] font-medium text-[#15803D]">Approved</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLaundryApproved(true)}
                    className="cursor-pointer rounded-lg bg-[#0E6E68] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#168C83]"
                  >
                    Approve
                  </button>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function StaffView() {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
          — ADMINISTRATION
        </p>
        <h3 className="text-lg font-bold text-[#0D0444]">Staff &amp; Memberships</h3>
        <p className="text-xs text-[#64748B]">
          Manage authorized staff members and 9 role-based access scopes.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#EAE6DD] bg-white">
        <table className="w-full min-w-[460px] text-left text-xs">
          <thead>
            <tr className="border-b border-[#EFECE6] text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Hotel Role</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F1EC]">
            {staffMembers.map((member) => (
              <tr key={member.email} className="hover:bg-[#FAF9F5]">
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#0D0444]">{member.name}</div>
                  <div className="text-[11px] text-[#64748B]">{member.email}</div>
                </td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-[#E6F4F2] px-2.5 py-0.5 text-[10px] font-bold text-[#0E6E68]">
                    {member.role}
                  </span>
                </td>
                <td className="px-4 py-3 text-[#475569]">{member.dept}</td>
                <td className="px-4 py-3 font-semibold text-[#15803D]">{member.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PricingView() {
  const [deluxeRate, setDeluxeRate] = useState('12500');
  const [savedBanner, setSavedBanner] = useState(false);

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
          — ADMINISTRATION
        </p>
        <h3 className="text-lg font-bold text-[#0D0444]">Pricing &amp; Rates</h3>
        <p className="text-xs text-[#64748B]">
          Configure authoritative room tariffs and modular adult/child meal-plan surcharges.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[#EAE6DD] bg-white p-4 space-y-3">
          <div className="text-sm font-bold text-[#0D0444]">Deluxe Category Rate (KES)</div>
          <label className="block text-xs text-[#64748B]">
            Nightly base rate (KES)
            <input
              type="number"
              value={deluxeRate}
              onChange={(e) => {
                setDeluxeRate(e.target.value);
                setSavedBanner(false);
              }}
              className="mt-1.5 w-full rounded-xl border border-[#E2DDD3] bg-[#FAF9F5] px-3 py-2 text-sm font-semibold text-[#0D0444] tabular-nums focus:border-[#0E6E68] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={() => setSavedBanner(true)}
            className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl bg-[#0E6E68] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#168C83]"
          >
            {savedBanner ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            <span>{savedBanner ? 'Sample rate updated' : 'Save rates'}</span>
          </button>
        </div>

        <div className="rounded-xl border border-[#EAE6DD] bg-white p-4 space-y-2.5 text-xs">
          <div className="text-sm font-bold text-[#0D0444]">Active Meal Plans</div>
          {[
            { plan: 'Room Only (RO)', adult: 'KES 0', child: 'KES 0' },
            { plan: 'Bed & Breakfast (BB)', adult: '+ KES 1,800', child: '+ KES 900' },
            { plan: 'Half Board (HB)', adult: '+ KES 3,500', child: '+ KES 1,750' },
            { plan: 'Full Board (FB)', adult: '+ KES 5,200', child: '+ KES 2,600' },
          ].map((m) => (
            <div key={m.plan} className="flex items-center justify-between border-b border-[#F3F1EC] pb-2 last:border-b-0">
              <span className="font-semibold text-[#0D0444]">{m.plan}</span>
              <span className="font-mono text-[#475569] tabular-nums">
                Adult {m.adult} · Child {m.child}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AuditTrailView() {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-semibold tracking-wider text-[#0E6E68] uppercase">
          — ADMINISTRATION
        </p>
        <h3 className="text-lg font-bold text-[#0D0444]">Audit Trail</h3>
        <p className="text-xs text-[#64748B]">
          Append-only record of operational actions, who performed them, and affected records.
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#EAE6DD] bg-white">
        <table className="w-full min-w-[460px] text-left text-xs">
          <thead>
            <tr className="border-b border-[#EFECE6] text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
              <th className="px-4 py-3">When</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Subject</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F1EC]">
            {auditEntries.map((entry, idx) => (
              <tr key={idx} className="hover:bg-[#FAF9F5]">
                <td className="px-4 py-3 font-mono text-[#64748B]">{entry.when}</td>
                <td className="px-4 py-3 font-semibold text-[#0D0444]">{entry.action}</td>
                <td className="px-4 py-3 text-[#475569]">{entry.actor}</td>
                <td className="px-4 py-3 font-mono text-[#0E6E68]">{entry.subject}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
