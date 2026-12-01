"use client";

import { useInventoryHistory } from "./useInventoryHistory";
import { formatQty } from "@/lib/inventory";

type Movement = {
  id: string;
  itemName: string;
  unit: string;
  type: string;
  quantity: number;
  beforeQty: number;
  afterQty: number;
  reference: string | null;
  userName: string;
  createdAt: string;
};

const TYPE_LABEL: Record<string, string> = {
  PURCHASE: "Purchase",
  MEAL_SALE: "Meal Sale",
  WASTAGE: "Wastage",
  ADJUSTMENT: "Stock Adjustment",
  OPENING_BALANCE: "Opening Balance",
};

function isMovement(value: unknown): value is Movement {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return [row.id, row.itemName, row.unit, row.type, row.userName].every(v => typeof v === "string") && (row.reference === null || typeof row.reference === "string") && [row.quantity, row.beforeQty, row.afterQty].every(v => typeof v === "number" && Number.isFinite(v)) && typeof row.createdAt === "string" && Number.isFinite(Date.parse(row.createdAt));
}

export default function MovementsTab() {
  const { rows: movements, error, loading, load } = useInventoryHistory("/api/stock-movements", isMovement);

  return (
    <div>
      <p className="text-xs text-text-secondary mb-3">Showing up to 200 movements.</p>
      {loading && <p role="status" className="mb-3 text-sm">Loading movements...</p>}
      {error && <p role="alert" className="mb-3 text-sm text-danger">{error} <button type="button" className="underline" onClick={() => void load()}>Retry</button></p>}
    <div className="card overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-text-secondary border-b border-border">
            <th className="px-4 py-3 font-medium">Date &amp; Time</th>
            <th className="px-4 py-3 font-medium">Item</th>
            <th className="px-4 py-3 font-medium">Type</th>
            <th className="px-4 py-3 font-medium">Quantity</th>
            <th className="px-4 py-3 font-medium">Before → After</th>
            <th className="px-4 py-3 font-medium">Reference</th>
            <th className="px-4 py-3 font-medium">User</th>
          </tr>
        </thead>
        <tbody>
          {movements?.map((m) => (
            <tr key={m.id} className="border-b border-border last:border-0">
              <td className="px-4 py-3 text-text-secondary whitespace-nowrap">
                {new Date(m.createdAt).toLocaleString()}
              </td>
              <td className="px-4 py-3 font-medium">{m.itemName}</td>
              <td className="px-4 py-3">{TYPE_LABEL[m.type] ?? m.type}</td>
              <td className={`px-4 py-3 ${m.quantity < 0 ? "text-danger" : "text-success"}`}>
                {m.quantity > 0 ? "+" : ""}
                {formatQty(m.quantity, m.unit)}
              </td>
              <td className="px-4 py-3 text-text-secondary">
                {formatQty(m.beforeQty, m.unit)} → {formatQty(m.afterQty, m.unit)}
              </td>
              <td className="px-4 py-3 text-text-secondary">{m.reference || "—"}</td>
              <td className="px-4 py-3 text-text-secondary">{m.userName}</td>
            </tr>
          ))}
          {movements?.length === 0 && (
            <tr>
              <td colSpan={7} className="px-4 py-8 text-center text-text-secondary">
                No stock movements yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
    </div>
  );
}