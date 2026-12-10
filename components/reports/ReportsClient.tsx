"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";
import ChartCard from "@/components/ui/ChartCard";
import KpiCard from "@/components/ui/KpiCard";
import StateNotice from "@/components/ui/StateNotice";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { BarChart3, FileSpreadsheet, FileText, RefreshCw } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import Decimal from "decimal.js";
import { roundMoneyDecimal } from "@/lib/billing";
import {
  formatQty,
  STOCK_STATUS_BADGE_CLASS,
  STOCK_STATUS_LABEL,
  type StockStatus,
} from "@/lib/inventory";
import { HOTEL_TIMEZONE } from "@/lib/dates";

type BookingRow = {
  id: string;
  code: string;
  guest: { id: string; fullName: string; phone: string | null; email: string | null };
  checkInDate: string;
  checkOutDate: string;
  createdAt: string;
  status: string;
  source: string;
  adults: number;
  children: number;
  rooms: { number: string; roomType: string; nightlyRate: number }[];
  bookedAccommodation: number;
  cancelledAccommodation: number;
  accommodationSpent: number;
  restaurantSpent: number;
  otherSpent: number;
  totalBilled: number;
  amountPaid: number;
  balance: number;
  balanceDue: number;
  creditBalance: number;
  folioCount: number;
  foliosClosed: boolean;
};

type RestaurantSale = {
  id: string;
  itemName: string;
  description: string;
  quantity: number;
  unitPrice: number;
  total: number;
  createdAt: string;
  channel: "PAY_NOW" | "ROOM_CHARGE";
  guestName: string;
  reservationCode: string | null;
  roomNumbers: string[];
  folioClosed: boolean;
};

type StockRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  isActive: boolean;
  currentStock: number;
  reorderLevel: number;
  status: StockStatus;
  usedInSales: number;
  wastage: number;
  adjustmentAdded: number;
  adjustmentRemoved: number;
  costPerUnit: number;
  currentValue: number;
  usageCost: number;
  wastageCost: number;
};

type ReportData = {
  range: {
    start: string;
    end: string;
    startDate: string;
    endDate: string;
    timeZone: string;
    bookingBasis: "STAY_OVERLAP";
  };
  billed: { type: string; total: number }[];
  billedTotal: number;
  collected: { method: string; total: number }[];
  collectedTotal: number;
  expensesBreakdown: { category: string; total: number }[];
  expensesTotal: number;
  netCashFlow: number;
  bookingSummary: {
    totalBookings: number;
    statusCounts: Record<string, number>;
    bookedAccommodation: number;
    cancelledAccommodation: number;
    totalBilled: number;
    amountPaid: number;
    balanceDue: number;
    creditBalance: number;
  };
  bookingHistory: BookingRow[];
  restaurant: {
    summary: {
      revenue: number;
      itemsSold: number;
      saleLines: number;
      payNowRevenue: number;
      roomChargeRevenue: number;
    };
    revenueByDay: { date: string; revenue: number }[];
    topItems: { itemName: string; quantity: number; revenue: number }[];
    sales: RestaurantSale[];
  };
  inventory: {
    summary: {
      activeItems: number;
      lowStockItems: number;
      outOfStockItems: number;
      currentStockValue: number;
      usageCost: number;
      wastageCost: number;
    };
    items: StockRow[];
  };
};

type Tab = "overview" | "bookings" | "restaurant" | "inventory";

const TYPE_LABEL: Record<string, string> = {
  ROOM_CHARGE: "Room Charges",
  RESTAURANT: "Restaurant",
  LAUNDRY: "Laundry",
  OTHER_SERVICE: "Other Services",
  DISCOUNT: "Discounts",
  TAX: "Tax",
};

const STATUS_LABEL: Record<string, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  CHECKED_IN: "Checked In",
  CHECKED_OUT: "Checked Out",
  CANCELLED: "Cancelled",
  NO_SHOW: "No Show",
};

const STATUS_CLASS: Record<string, string> = {
  PENDING: "bg-warning-bg text-warning border border-warning/20",
  CONFIRMED: "bg-info-bg text-info border border-info/20",
  CHECKED_IN: "bg-success-bg text-success border border-success/20",
  CHECKED_OUT: "bg-surface-secondary text-text-secondary border border-border",
  CANCELLED: "bg-danger-bg text-danger border border-danger/20",
  NO_SHOW: "bg-danger-bg text-danger border border-danger/20",
};

const COLORS = ["#0B0244", "#1C989E", "#DB921F", "#15803D", "#0369A1", "#B91C1C"];

function toInputDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMoney(value: number) {
  return value.toLocaleString("en-KE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-KE", {
    timeZone: HOTEL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function shortDate(value: string) {
  const [, month, day] = value.split("-");
  return `${day}/${month}`;
}

function humanize(value: string) {
  return value
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function StatCard({
  label,
  value,
  tone = "default",
  note,
}: {
  label: string;
  value: string;
  tone?: "default" | "success" | "danger" | "warning";
  note?: string;
}) {
  return <KpiCard label={label} value={value} tone={tone} subtext={note} />;
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="min-h-[288px] flex flex-col items-center justify-center text-text-muted text-sm">
      <BarChart3 size={28} className="mb-2 opacity-50" />
      {message}
    </div>
  );
}

function ChartViewport({ height = 280, children }: { height?: number; children: ReactElement }) {
  if (typeof ResizeObserver === "undefined") {
    return (
      <div className="flex items-center justify-center text-xs text-text-secondary" style={{ height }}>
        Chart preview
      </div>
    );
  }
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

function DonutGraph({
  data,
  valueFormatter,
}: {
  data: { name: string; value: number }[];
  valueFormatter: (value: number) => string;
}) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return <EmptyChart message="No data for this period." />;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
      <ChartViewport height={230}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={56}
            outerRadius={86}
            paddingAngle={2}
            stroke="#FFFFFF"
            strokeWidth={2}
          >
            {data.map((entry, index) => (
              <Cell key={entry.name} fill={COLORS[index % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip
            formatter={(val) => valueFormatter(Number(val ?? 0))}
            contentStyle={{
              backgroundColor: "#FFFFFF",
              borderColor: "#EAE9E4",
              borderRadius: "10px",
              fontSize: "12px",
            }}
          />
        </PieChart>
      </ChartViewport>
      <div className="space-y-2 text-xs">
        {data.map((item, index) => (
          <div key={item.name} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 min-w-0">
              <span
                className="h-2.5 w-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: COLORS[index % COLORS.length] }}
              />
              <span className="truncate text-text-secondary">{item.name}</span>
            </span>
            <span className="font-semibold tabular-nums text-navy shrink-0">
              {valueFormatter(item.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HorizontalBarGraph({
  data,
  valueFormatter,
  color = "#1C989E",
  maxItems = 8,
}: {
  data: { name: string; value: number }[];
  valueFormatter: (value: number) => string;
  color?: string;
  maxItems?: number;
}) {
  const rows = [...data].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, maxItems);
  const hasNegative = rows.some((r) => r.value < 0);

  return (
    <ChartViewport height={Math.max(240, rows.length * 36 + 32)}>
      <BarChart data={rows} layout="vertical" margin={{ top: 8, right: 20, left: 8, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#EAE9E4" horizontal={false} />
        <XAxis
          type="number"
          tick={{ fontSize: 11, fill: "#5E635E" }}
          tickFormatter={(v) => Number(v).toLocaleString("en-KE", { maximumFractionDigits: 0 })}
        />
        <YAxis
          type="category"
          dataKey="name"
          width={110}
          tick={{ fontSize: 11, fill: "#1A1D1A" }}
        />
        {hasNegative && <ReferenceLine x={0} stroke="#5E635E" />}
        <Tooltip
          formatter={(val) => valueFormatter(Number(val ?? 0))}
          contentStyle={{
            backgroundColor: "#FFFFFF",
            borderColor: "#EAE9E4",
            borderRadius: "10px",
            fontSize: "12px",
          }}
        />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={22}>
          {rows.map((row) => (
            <Cell key={row.name} fill={row.value < 0 ? "#B91C1C" : color} />
          ))}
        </Bar>
      </BarChart>
    </ChartViewport>
  );
}

function RevenueLineGraph({ data }: { data: { date: string; revenue: number }[] }) {
  const chartData = data.map((item) => ({
    ...item,
    label: shortDate(item.date),
  }));

  return (
    <ChartViewport height={280}>
      <AreaChart data={chartData} margin={{ top: 12, right: 16, left: 4, bottom: 8 }}>
        <defs>
          <linearGradient id="luxuryTealFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#1C989E" stopOpacity={0.28} />
            <stop offset="95%" stopColor="#1C989E" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#EAE9E4" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#5E635E" }} />
        <YAxis
          tick={{ fontSize: 11, fill: "#5E635E" }}
          tickFormatter={(v) => Number(v).toLocaleString("en-KE", { maximumFractionDigits: 0 })}
        />
        <Tooltip
          formatter={(val) => formatMoney(Number(val ?? 0))}
          labelFormatter={(_, payload) => payload?.[0]?.payload?.date ?? ""}
          contentStyle={{
            backgroundColor: "#FFFFFF",
            borderColor: "#EAE9E4",
            borderRadius: "10px",
            fontSize: "12px",
          }}
        />
        <Area
          type="monotone"
          dataKey="revenue"
          stroke="#127378"
          strokeWidth={2.5}
          fill="url(#luxuryTealFill)"
          dot={{ r: 3.5, fill: "#0B0244", stroke: "#FFFFFF", strokeWidth: 1.5 }}
          activeDot={{ r: 5, fill: "#DB921F", stroke: "#FFFFFF", strokeWidth: 2 }}
        />
      </AreaChart>
    </ChartViewport>
  );
}

function StockCostGraph({
  data,
}: {
  data: { name: string; salesUsage: number; wastage: number }[];
}) {
  return (
    <ChartViewport height={Math.max(250, data.length * 32 + 40)}>
      <BarChart data={data} layout="vertical" margin={{ top: 8, right: 20, left: 8, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#EAE9E4" horizontal={false} />
        <XAxis
          type="number"
          tick={{ fontSize: 11, fill: "#5E635E" }}
          tickFormatter={(v) => Number(v).toLocaleString("en-KE", { maximumFractionDigits: 0 })}
        />
        <YAxis
          type="category"
          dataKey="name"
          width={110}
          tick={{ fontSize: 11, fill: "#1A1D1A" }}
        />
        <Tooltip
          formatter={(val) => formatMoney(Number(val ?? 0))}
          contentStyle={{
            backgroundColor: "#FFFFFF",
            borderColor: "#EAE9E4",
            borderRadius: "10px",
            fontSize: "12px",
          }}
        />
        <Bar dataKey="salesUsage" name="Meal sales usage" stackId="a" fill="#1C989E" maxBarSize={20} />
        <Bar
          dataKey="wastage"
          name="Wastage"
          stackId="a"
          fill="#B91C1C"
          radius={[0, 4, 4, 0]}
          maxBarSize={20}
        />
      </BarChart>
    </ChartViewport>
  );
}

export default function ReportsClient() {
  const [start, setStart] = useState(() => {
    const now = new Date();
    return toInputDate(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [end, setEnd] = useState(() => toInputDate(new Date()));
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"excel" | "pdf" | null>(null);
  const [loading, setLoading] = useState(true);
  const requestRef = useRef<{ generation: number; controller: AbortController | null }>({ generation: 0, controller: null });

  function load(selectedStart: string, selectedEnd: string) {
    requestRef.current.controller?.abort();
    const controller = new AbortController();
    const generation = ++requestRef.current.generation;
    requestRef.current.controller = controller;
    setError(null);
    setExportError(null);
    // Never allow a previous period to be exported while a new one is pending
    // or after it fails. Abort alone is insufficient if a response is cached or
    // a fetch implementation resolves despite cancellation.
    setData(null);
    setLoading(true);
    fetch(`/api/reports?start=${encodeURIComponent(selectedStart)}&end=${encodeURIComponent(selectedEnd)}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error || "Could not load the report.");
        }
        const result: unknown = await response.json();
        if (!result || typeof result !== "object" || !("range" in result) || !result.range || typeof result.range !== "object" || !("startDate" in result.range) || !("endDate" in result.range) || result.range.startDate !== selectedStart || result.range.endDate !== selectedEnd) throw new Error("The report response does not match the selected date range.");
        return result as ReportData;
      })
      .then((result) => { if (requestRef.current.generation === generation) setData(result); })
      .catch((loadError: unknown) => { if (requestRef.current.generation === generation && !controller.signal.aborted) setError(loadError instanceof Error ? loadError.message : "Could not load the report."); })
      .finally(() => { if (requestRef.current.generation === generation) setLoading(false); });
  }

  useEffect(() => {
    const requests = requestRef.current;
    load(start, end);
    return () => { requests.generation++; requests.controller?.abort(); };
    // Load the default range only once. Date changes are applied explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyPreset(preset: "week" | "month" | "year") {
    const today = new Date();
    let from: Date;
    if (preset === "week") {
      from = new Date(today);
      from.setDate(today.getDate() - 6);
    } else if (preset === "month") {
      from = new Date(today.getFullYear(), today.getMonth(), 1);
    } else {
      from = new Date(today.getFullYear(), 0, 1);
    }
    const selectedStart = toInputDate(from);
    const selectedEnd = toInputDate(today);
    setStart(selectedStart);
    setEnd(selectedEnd);
    load(selectedStart, selectedEnd);
  }

  async function downloadReport(format: "excel" | "pdf") {
    if (!data || exporting) return;
    setExportError(null);
    setExporting(format);
    try {
      const exporter = await import("@/lib/report-export");
      if (format === "excel") exporter.downloadReportsExcel(data);
      else await exporter.downloadReportsPdf(data);
    } catch (downloadError) {
      console.error(downloadError);
      setExportError(`Could not create the ${format === "excel" ? "Excel" : "PDF"} report.`);
    } finally {
      setExporting(null);
    }
  }

  const stockValueByCategory = useMemo(() => {
    if (!data) return [];
    const totals = new Map<string, Decimal>();
    for (const item of data.inventory.items) {
      if (!item.isActive) continue;
      totals.set(
        item.category,
        (totals.get(item.category) ?? new Decimal(0)).plus(String(item.currentValue))
      );
    }
    return [...totals.entries()]
      .map(([category, value]) => ({ category, value: roundMoneyDecimal(value).toNumber() }))
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);
  }, [data]);

  const stockUsageChart = useMemo(() => {
    if (!data) return [];
    return data.inventory.items
      .filter((item) => item.usageCost > 0 || item.wastageCost > 0)
      .sort((a, b) =>
        new Decimal(String(b.usageCost))
          .plus(String(b.wastageCost))
          .minus(new Decimal(String(a.usageCost)).plus(String(a.wastageCost)))
          .toNumber()
      )
      .slice(0, 10)
      .map((item) => ({
        name: item.name,
        salesUsage: item.usageCost,
        wastage: item.wastageCost,
      }));
  }, [data]);

  const bookingStatusChart = data
    ? Object.entries(data.bookingSummary.statusCounts)
        .filter(([, count]) => count > 0)
        .map(([status, count]) => ({ name: STATUS_LABEL[status] ?? humanize(status), value: count }))
    : [];

  const billedChart = data
    ? data.billed
        .filter((item) => item.total > 0)
        .map((item) => ({ name: TYPE_LABEL[item.type] ?? humanize(item.type), value: item.total }))
    : [];

  const tabs: { id: Tab; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "bookings", label: "Booking History" },
    { id: "restaurant", label: "Restaurant" },
    { id: "inventory", label: "Stock" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <WorkspaceHeading section="Insights">Reports</WorkspaceHeading>
          <p className="text-text-secondary text-sm mt-1">
            Financial performance, booking spend, restaurant revenue, and stock movement.
          </p>
        </div>
        {data && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              onClick={() => downloadReport("excel")}
              className="btn-secondary text-sm"
              disabled={loading || exporting !== null}
            >
              <FileSpreadsheet size={16} />
              {exporting === "excel" ? "Creating Excel…" : "Download Excel"}
            </button>
            <button
              onClick={() => downloadReport("pdf")}
              className="btn-secondary text-sm"
              disabled={loading || exporting !== null}
            >
              <FileText size={16} />
              {exporting === "pdf" ? "Creating PDF…" : "Download PDF"}
            </button>
            <p className="text-xs text-text-muted bg-background px-3 py-2 rounded-control border border-border">
              {formatDate(data.range.start)} – {formatDate(data.range.end)}
            </p>
          </div>
        )}
      </div>

      <div className="mb-4" role="note">
        <StateNotice tone="warning" role="status">
          Amounts have no currency label because historical transaction currency is not reliably recorded. Totals do not establish that all entries use the same currency. Records with inconsistent hotel links may be excluded, so investigate incomplete history before relying on these reports.
        </StateNotice>
      </div>
      <div className="flex flex-wrap items-end gap-3 mb-5">
        <div className="flex flex-wrap gap-2">
          <button onClick={() => applyPreset("week")} className="btn-secondary text-xs">
            Last 7 Days
          </button>
          <button onClick={() => applyPreset("month")} className="btn-secondary text-xs">
            This Month
          </button>
          <button onClick={() => applyPreset("year")} className="btn-secondary text-xs">
            This Year
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className="text-xs text-text-secondary block mb-1">From</label>
            <input
              type="date"
              value={start}
              onChange={(event) => setStart(event.target.value)}
              className="rounded-control border border-border px-2 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-text-secondary block mb-1">To</label>
            <input
              type="date"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
              className="rounded-control border border-border px-2 py-1.5 text-sm"
            />
          </div>
          <button onClick={() => load(start, end)} className="btn-primary text-sm" disabled={loading}>
            Apply
          </button>
          <button
            onClick={() => load(start, end)}
            className="btn-secondary text-sm flex items-center gap-1.5"
            title="Reload the numbers for the selected date range"
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-border mb-6">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              activeTab === tab.id
                ? "border-navy text-navy font-semibold"
                : "border-transparent text-text-secondary hover:text-text-primary"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <p className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2 mb-4">
          {error}
        </p>
      )}
      {exportError && (
        <p className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2 mb-4">
          {exportError}
        </p>
      )}

      {loading && !data && <p className="text-sm text-text-secondary">Loading report...</p>}

      {data && (
        <>
          {loading && (
            <p className="text-xs text-text-muted mb-3 flex items-center gap-1.5">
              <RefreshCw size={12} className="animate-spin" /> Refreshing report…
            </p>
          )}

          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
                <StatCard label="Revenue Billed" value={formatMoney(data.billedTotal)} />
                <StatCard label="Net Payment Entries" value={formatMoney(data.collectedTotal)} tone="success" />
                <StatCard label="Approved Expenses" value={formatMoney(data.expensesTotal)} tone="danger" />
                <StatCard
                  label="Net Payments Less Approved Expenses"
                  value={formatMoney(data.netCashFlow)}
                  tone={data.netCashFlow >= 0 ? "success" : "danger"}
                />
                <StatCard
                  label="Restaurant Revenue"
                  value={formatMoney(data.restaurant.summary.revenue)}
                  note="Completed sales"
                />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <ChartCard
                  title="Billed Revenue Mix"
                  note="Charges posted inside the selected period."
                  table={{
                    columns: ["Category", "Amount"],
                    rows: billedChart.map((item) => [item.name, formatMoney(item.value)]),
                  }}
                >
                  {billedChart.length === 0 ? (
                    <EmptyChart message="No billed revenue in this period." />
                  ) : (
                    <DonutGraph data={billedChart} valueFormatter={formatMoney} />
                  )}
                </ChartCard>

                <ChartCard
                  title="Net Payment Entries by Method"
                  table={{
                    columns: ["Method", "Amount"],
                    rows: data.collected.map((item) => [item.method, formatMoney(item.total)]),
                  }}
                >
                  {data.collected.length === 0 ? (
                    <EmptyChart message="No completed payments in this period." />
                  ) : (
                    <HorizontalBarGraph
                      data={data.collected.map((item) => ({ name: item.method, value: item.total }))}
                      valueFormatter={formatMoney}
                      color="#15803D"
                    />
                  )}
                </ChartCard>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="card">
                  <h3 className="mb-3">Revenue Billed</h3>
                  <p className="text-xs text-text-muted mb-3">
                    Charges posted in this period differ from net payment entries. Reversals are not proof of an external refund.
                  </p>
                  <div className="space-y-2">
                    {data.billed.map((item) => (
                      <div key={item.type} className="flex justify-between gap-3 text-sm">
                        <span className="text-text-secondary">{TYPE_LABEL[item.type] ?? humanize(item.type)}</span>
                        <span className="font-medium tabular-nums">{formatMoney(item.total)}</span>
                      </div>
                    ))}
                    {data.billed.length === 0 && <p className="text-sm text-text-secondary">No billed items.</p>}
                  </div>
                </div>

                <div className="card">
                  <h3 className="mb-3">Net Payment Entries by Method</h3>
                  <div className="space-y-2">
                    {data.collected.map((item) => (
                      <div key={item.method} className="flex justify-between gap-3 text-sm">
                        <span className="text-text-secondary">{item.method}</span>
                        <span className="font-medium tabular-nums">{formatMoney(item.total)}</span>
                      </div>
                    ))}
                    {data.collected.length === 0 && <p className="text-sm text-text-secondary">No payments.</p>}
                  </div>
                </div>

                <div className="card">
                  <h3 className="mb-3">Approved Expenses</h3>
                  <div className="space-y-2">
                    {data.expensesBreakdown.map((item) => (
                      <div key={item.category} className="flex justify-between gap-3 text-sm">
                        <span className="text-text-secondary">{item.category}</span>
                        <span className="font-medium text-danger">{formatMoney(item.total)}</span>
                      </div>
                    ))}
                    {data.expensesBreakdown.length === 0 && <p className="text-sm text-text-secondary">No approved expenses.</p>}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "bookings" && (
            <div className="space-y-6">
              <p className="text-xs text-text-muted">
                Includes every stay that overlaps the selected dates. Spend and payment columns show the booking&apos;s complete folio history. Debt and credit are summed separately per folio; net payments include reversals and do not prove disbursement. Booked and cancelled estimates use assigned room rates and stay length less discount, not frozen pricing, meals, taxes or separately priced extensions. Room types are current assignments, not historical tariff evidence.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-4">
                <StatCard label="Bookings" value={data.bookingSummary.totalBookings.toLocaleString()} />
                <StatCard label="Booked Room Estimate" value={formatMoney(data.bookingSummary.bookedAccommodation)} note="Excludes cancelled; not frozen price" />
                <StatCard label="Cancelled Room Estimate" value={formatMoney(data.bookingSummary.cancelledAccommodation ?? 0)} tone="danger" />
                <StatCard label="Total Guest Spend" value={formatMoney(data.bookingSummary.totalBilled)} />
                <StatCard label="Net Payments" value={formatMoney(data.bookingSummary.amountPaid)} tone="success" />
                <StatCard label="Balance Due" value={formatMoney(data.bookingSummary.balanceDue)} tone="warning" />
                <StatCard label="Guest Credit" value={formatMoney(data.bookingSummary.creditBalance)} />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                <ChartCard
                  title="Booking Status"
                  table={{
                    columns: ["Status", "Bookings"],
                    rows: bookingStatusChart.map((item) => [item.name, item.value.toLocaleString()]),
                  }}
                >
                  {bookingStatusChart.length === 0 ? (
                    <EmptyChart message="No bookings overlap this period." />
                  ) : (
                    <DonutGraph
                      data={bookingStatusChart}
                      valueFormatter={(value) => value.toLocaleString()}
                    />
                  )}
                </ChartCard>

                <div className="card xl:col-span-2 overflow-hidden">
                  <h3>Booking and Guest Spend History</h3>
                  <div className="overflow-x-auto mt-3">
                    <table className="w-full text-xs whitespace-nowrap">
                      <thead className="text-left text-text-muted border-b border-border">
                        <tr>
                          <th className="py-2 pr-4">Reservation</th>
                          <th className="py-2 pr-4">Guest</th>
                          <th className="py-2 pr-4">Stay / Rooms</th>
                          <th className="py-2 pr-4">Status</th>
                          <th className="py-2 pr-4 text-right">Booked Estimate</th>
                          <th className="py-2 pr-4 text-right">Cancelled Estimate</th>
                          <th className="py-2 pr-4 text-right">Accommodation</th>
                          <th className="py-2 pr-4 text-right">Restaurant</th>
                          <th className="py-2 pr-4 text-right">Other</th>
                          <th className="py-2 pr-4 text-right">Total Spend</th>
                          <th className="py-2 pr-4 text-right">Net Payments</th>
                          <th className="py-2 pr-4 text-right">Folio Debt</th>
                          <th className="py-2 text-right">Folio Credit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.bookingHistory.map((booking) => (
                          <tr key={booking.id} className="border-b border-border/70 align-top">
                            <td className="py-3 pr-4">
                              <p className="font-medium">{booking.code}</p>
                              <p className="text-text-muted">{humanize(booking.source)}</p>
                            </td>
                            <td className="py-3 pr-4">
                              <p>{booking.guest.fullName}</p>
                              <p className="text-text-muted">{booking.guest.phone ?? booking.guest.email ?? "—"}</p>
                            </td>
                            <td className="py-3 pr-4">
                              <p>{formatDate(booking.checkInDate)} – {formatDate(booking.checkOutDate)}</p>
                              <p className="text-text-muted">
                                {booking.rooms.map((room) => `${room.number} (${room.roomType})`).join(", ") || "No room"}
                              </p>
                            </td>
                            <td className="py-3 pr-4">
                              <span className={`badge ${STATUS_CLASS[booking.status] ?? "bg-text-primary/10 text-text-secondary"}`}>
                                {STATUS_LABEL[booking.status] ?? humanize(booking.status)}
                              </span>
                            </td>
                            <td className="py-3 pr-4 text-right tabular-nums">{formatMoney(booking.bookedAccommodation)}</td>
                            <td className={`py-3 pr-4 text-right ${(booking.cancelledAccommodation ?? 0) > 0 ? "text-danger font-medium" : "text-text-muted"}`}>
                              {formatMoney(booking.cancelledAccommodation ?? 0)}
                            </td>
                            <td className="py-3 pr-4 text-right tabular-nums">{formatMoney(booking.accommodationSpent)}</td>
                            <td className="py-3 pr-4 text-right tabular-nums">{formatMoney(booking.restaurantSpent)}</td>
                            <td className="py-3 pr-4 text-right tabular-nums">{formatMoney(booking.otherSpent)}</td>
                            <td className="py-3 pr-4 text-right font-medium tabular-nums">{formatMoney(booking.totalBilled)}</td>
                            <td className="py-3 pr-4 text-right text-success">{formatMoney(booking.amountPaid)}</td>
                            <td className={`py-3 pr-4 text-right font-medium ${booking.balanceDue > 0 ? "text-danger" : ""}`}>
                              {formatMoney(booking.balanceDue)}
                            </td>
                            <td className="py-3 text-right tabular-nums">{formatMoney(booking.creditBalance)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {data.bookingHistory.length === 0 && (
                      <p className="text-sm text-text-secondary py-8 text-center">No bookings overlap this period.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "restaurant" && (
            <div className="space-y-6">
              <p className="text-xs text-text-muted">
                Completed restaurant sales recorded in the selected period. Includes pay-now and charge-to-room sales.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
                <StatCard label="Restaurant Revenue" value={formatMoney(data.restaurant.summary.revenue)} />
                <StatCard label="Items Sold" value={data.restaurant.summary.itemsSold.toLocaleString()} />
                <StatCard label="Sale Lines" value={data.restaurant.summary.saleLines.toLocaleString()} />
                <StatCard label="Paid Now" value={formatMoney(data.restaurant.summary.payNowRevenue)} tone="success" />
                <StatCard label="Charged to Rooms" value={formatMoney(data.restaurant.summary.roomChargeRevenue)} />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <ChartCard title="Restaurant Revenue by Day">
                  {data.restaurant.revenueByDay.length === 0 ? (
                    <EmptyChart message="No restaurant sales in this period." />
                  ) : (
                    <RevenueLineGraph data={data.restaurant.revenueByDay} />
                  )}
                </ChartCard>

                <ChartCard
                  title="Top Restaurant Items"
                  note="Ranked by revenue."
                  table={{
                    columns: ["Item", "Revenue"],
                    rows: data.restaurant.topItems.map((item) => [item.itemName, formatMoney(item.revenue)]),
                  }}
                >
                  {data.restaurant.topItems.length === 0 ? (
                    <EmptyChart message="No restaurant items sold in this period." />
                  ) : (
                    <HorizontalBarGraph
                      data={data.restaurant.topItems.map((item) => ({
                        name: item.itemName,
                        value: item.revenue,
                      }))}
                      valueFormatter={formatMoney}
                      color="#DB921F"
                    />
                  )}
                </ChartCard>
              </div>

              <div className="card overflow-hidden">
                <h3>Restaurant Sales History</h3>
                <div className="overflow-x-auto mt-3">
                  <table className="w-full text-xs whitespace-nowrap">
                    <thead className="text-left text-text-muted border-b border-border">
                      <tr>
                        <th className="py-2 pr-4">Date</th>
                        <th className="py-2 pr-4">Item</th>
                        <th className="py-2 pr-4">Guest / Room</th>
                        <th className="py-2 pr-4">Sale Type</th>
                        <th className="py-2 pr-4 text-right">Qty</th>
                        <th className="py-2 pr-4 text-right">Unit Price</th>
                        <th className="py-2 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.restaurant.sales.map((sale) => (
                        <tr key={sale.id} className="border-b border-border/70">
                          <td className="py-3 pr-4">{formatDate(sale.createdAt)}</td>
                          <td className="py-3 pr-4 font-medium">{sale.itemName}</td>
                          <td className="py-3 pr-4">
                            <p>{sale.guestName}</p>
                            <p className="text-text-muted">
                              {sale.reservationCode ? `${sale.reservationCode} · Room ${sale.roomNumbers.join(", ")}` : "Walk-in"}
                            </p>
                          </td>
                          <td className="py-3 pr-4">{sale.channel === "PAY_NOW" ? "Paid Now" : "Room Charge"}</td>
                          <td className="py-3 pr-4 text-right tabular-nums">{sale.quantity}</td>
                          <td className="py-3 pr-4 text-right tabular-nums">{formatMoney(sale.unitPrice)}</td>
                          <td className="py-3 text-right font-medium tabular-nums">{formatMoney(sale.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.restaurant.sales.length === 0 && (
                    <p className="text-sm text-text-secondary py-8 text-center">No restaurant sales in this period.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "inventory" && (
            <div className="space-y-6">
              <p className="text-xs text-text-muted">
                Recipe usage, wastage, and adjustments use the selected dates. Current stock is today&apos;s live inventory balance.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-4">
                <StatCard label="Active Items" value={data.inventory.summary.activeItems.toLocaleString()} />
                <StatCard label="Low / Out of Stock" value={data.inventory.summary.lowStockItems.toLocaleString()} tone="warning" />
                <StatCard label="Out of Stock" value={data.inventory.summary.outOfStockItems.toLocaleString()} tone="danger" />
                <StatCard label="Current Stock Value" value={formatMoney(data.inventory.summary.currentStockValue)} />
                <StatCard label="Stock Used in Sales" value={formatMoney(data.inventory.summary.usageCost)} />
                <StatCard label="Wastage Cost" value={formatMoney(data.inventory.summary.wastageCost)} tone="danger" />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <ChartCard
                  title="Stock Usage and Wastage Cost"
                  note="Top 10 items by estimated cost in the selected period."
                  table={{
                    columns: ["Item", "Meal Usage", "Wastage"],
                    rows: stockUsageChart.map((s) => [s.name, formatMoney(s.salesUsage), formatMoney(s.wastage)]),
                  }}
                >
                  {stockUsageChart.length === 0 ? (
                    <EmptyChart message="No recipe usage or wastage in this period." />
                  ) : (
                    <StockCostGraph data={stockUsageChart} />
                  )}
                </ChartCard>

                <ChartCard
                  title="Current Stock Value by Category"
                  note="Current live stock valued at each item’s recorded unit cost."
                  table={{
                    columns: ["Category", "Value"],
                    rows: stockValueByCategory.map((c) => [c.category, formatMoney(c.value)]),
                  }}
                >
                  {stockValueByCategory.length === 0 ? (
                    <EmptyChart message="No stock value is available." />
                  ) : (
                    <DonutGraph
                      data={stockValueByCategory.map((item) => ({
                        name: item.category,
                        value: item.value,
                      }))}
                      valueFormatter={formatMoney}
                    />
                  )}
                </ChartCard>
              </div>

              <div className="card overflow-hidden">
                <h3>Stock Usage and Current Stock</h3>
                <div className="overflow-x-auto mt-3">
                  <table className="w-full text-xs whitespace-nowrap">
                    <thead className="text-left text-text-muted border-b border-border">
                      <tr>
                        <th className="py-2 pr-4">Item</th>
                        <th className="py-2 pr-4">Category</th>
                        <th className="py-2 pr-4">Status</th>
                        <th className="py-2 pr-4 text-right">Used in Meals</th>
                        <th className="py-2 pr-4 text-right">Wastage</th>
                        <th className="py-2 pr-4 text-right">Adjustments +</th>
                        <th className="py-2 pr-4 text-right">Adjustments −</th>
                        <th className="py-2 pr-4 text-right">Current Stock</th>
                        <th className="py-2 pr-4 text-right">Reorder Level</th>
                        <th className="py-2 text-right">Current Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.inventory.items.map((item) => (
                        <tr key={item.id} className="border-b border-border/70">
                          <td className="py-3 pr-4">
                            <p className="font-medium">{item.name}</p>
                            <p className="text-text-muted">{item.sku}{!item.isActive ? " · Inactive" : ""}</p>
                          </td>
                          <td className="py-3 pr-4">{item.category}</td>
                          <td className="py-3 pr-4">
                            <span className={STOCK_STATUS_BADGE_CLASS[item.status]}>{STOCK_STATUS_LABEL[item.status]}</span>
                          </td>
                          <td className="py-3 pr-4 text-right tabular-nums">{formatQty(item.usedInSales, item.unit)}</td>
                          <td className="py-3 pr-4 text-right text-danger">{formatQty(item.wastage, item.unit)}</td>
                          <td className="py-3 pr-4 text-right text-success">{formatQty(item.adjustmentAdded, item.unit)}</td>
                          <td className="py-3 pr-4 text-right text-danger">{formatQty(item.adjustmentRemoved, item.unit)}</td>
                          <td className="py-3 pr-4 text-right font-medium">{formatQty(item.currentStock, item.unit)}</td>
                          <td className="py-3 pr-4 text-right tabular-nums">{formatQty(item.reorderLevel, item.unit)}</td>
                          <td className="py-3 text-right font-medium tabular-nums">{formatMoney(item.currentValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.inventory.items.length === 0 && (
                    <p className="text-sm text-text-secondary py-8 text-center">No inventory records are available.</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
