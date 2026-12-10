"use client";

import WorkspaceHeading from "@/components/ui/WorkspaceHeading";

import { useRef, useState } from "react";
import { reportDateKey } from "@/lib/reporting";
import { Plus, X, Check, XCircle } from "lucide-react";
import { useDurableMutation } from "@/components/recovery/DurableMutationProvider";
import { formatDisplayDate } from "@/lib/dates";

type Expense = {
  id: string;
  category: string;
  description: string;
  amount: number;
  paymentMethod: string;
  supplier: string | null;
  reference: string | null;
  status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED";
  requestedByName: string;
  createdAt: string;
};

const STATUS_BADGE: Record<Expense["status"], string> = {
  PENDING_APPROVAL: "badge bg-warning/10 text-warning",
  APPROVED: "badge bg-success/10 text-success",
  REJECTED: "badge bg-danger/10 text-danger",
};
const STATUS_LABEL: Record<Expense["status"], string> = {
  PENDING_APPROVAL: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

export default function ExpensesClient({
  currency = "currency unavailable",
  initialExpenses,
  currentMonth,
  currentUserRole,
}: {
  currency?: string;
  initialExpenses: Expense[];
  currentMonth: string;
  currentUserRole: string | null;
}) {
  const [expenses, setExpenses] = useState(initialExpenses);
  const [addOpen, setAddOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const reviewInFlight = useRef(false);
  const { submit: submitDurable, blocked } = useDurableMutation();
  const approvedThisMonth = expenses.filter((e) => e.status === "APPROVED" && reportDateKey(new Date(e.createdAt)).slice(0, 7) === currentMonth).reduce((sum, e) => sum + e.amount, 0);
  const pendingCount = expenses.filter((e) => e.status === "PENDING_APPROVAL").length;

  const canApprove = ["HOTEL_OWNER", "HOTEL_ADMIN", "MANAGER"].includes(currentUserRole ?? "");

  async function review(id: string, status: "APPROVED" | "REJECTED") {
    if (reviewInFlight.current || needsRefresh || blocked) return;
    reviewInFlight.current = true;
    setBusyId(id);
    setReviewError(null);
    try {
      const res = await submitDurable("EXPENSE_REVIEW", `/api/expenses/${encodeURIComponent(id)}`, "PATCH", { status });
      const data: unknown = await res.json();
      if (!res.ok) {
        const message = data && typeof data === "object" && "error" in data && typeof data.error === "string" ? data.error : "Could not update this expense.";
        throw new Error(message);
      }
      if (!data || typeof data !== "object" || !("id" in data) || data.id !== id || !("status" in data) || data.status !== status) throw new Error("The review response was not confirmed.");
      setExpenses((prev) => prev.map((e) => (e.id === id ? { ...e, status } : e)));
    } catch (error) {
      // A lost or invalid response can follow a committed review. No opposite
      // action or blind retry until the server state is loaded again.
      setNeedsRefresh(true);
      setReviewError(`${error instanceof Error ? error.message : "The review outcome is unknown."} If a request was saved, use the recovery panel to retry it. Refresh this page to check the current state before another review.`);
    } finally {
      reviewInFlight.current = false;
      setBusyId(null);
    }
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <WorkspaceHeading section="Finance">Expenses</WorkspaceHeading>
          <p className="text-text-secondary text-sm mt-1">
            Track hotel spending. Every expense needs approval before it counts as final.
          </p>
        </div>
        <button onClick={() => setAddOpen(true)} disabled={blocked} className="btn-primary shrink-0">
          <Plus size={16} /> Add Expense
        </button>
      </div>

      <p className="text-xs text-text-secondary mb-3">Summary covers only the expenses shown (up to 200 initially), not all hotel expenses. Historical expense currency is not reliably recorded; amounts may combine currencies.</p>
      <div className="grid grid-cols-2 gap-4 mb-6 max-w-md">
        <div className="card">
          <p className="text-xs text-text-muted">Listed approved this month</p>
          <p className="text-xl font-semibold mt-1">{approvedThisMonth.toLocaleString()}</p>
        </div>
        <div className="card">
          <p className="text-xs text-text-muted">Listed pending approval</p>
          <p className="text-xl font-semibold mt-1">{pendingCount}</p>
        </div>
      </div>
      {reviewError && <div role="alert" className="mb-4 text-sm text-danger">{reviewError} <button type="button" className="underline" onClick={() => window.location.reload()}>Refresh page</button></div>}

      <div className="card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-text-secondary border-b border-border">
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Category</th>
              <th className="px-4 py-3 font-medium">Description</th>
              <th className="px-4 py-3 font-medium">Amount</th>
              <th className="px-4 py-3 font-medium">Payment</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Requested By</th>
              {canApprove && <th className="px-4 py-3 font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {expenses.map((e) => (
              <tr key={e.id} className="border-b border-border last:border-0">
                <td className="px-4 py-3 text-text-secondary whitespace-nowrap">
                  {formatDisplayDate(e.createdAt)}
                </td>
                <td className="px-4 py-3 font-medium">{e.category}</td>
                <td className="px-4 py-3 text-text-secondary">{e.description}</td>
                <td className="px-4 py-3">{e.amount.toLocaleString()}</td>
                <td className="px-4 py-3 text-text-secondary">{e.paymentMethod}</td>
                <td className="px-4 py-3">
                  <span className={STATUS_BADGE[e.status]}>{STATUS_LABEL[e.status]}</span>
                </td>
                <td className="px-4 py-3 text-text-secondary">{e.requestedByName}</td>
                {canApprove && (
                  <td className="px-4 py-3">
                    {e.status === "PENDING_APPROVAL" && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => review(e.id, "APPROVED")}
                          disabled={busyId !== null || needsRefresh || blocked}
                          className="text-success hover:opacity-80 disabled:opacity-40"
                          aria-label={`Approve ${e.description}`}
                          title="Approve"
                        >
                          <Check size={16} />
                        </button>
                        <button
                          onClick={() => review(e.id, "REJECTED")}
                          disabled={busyId !== null || needsRefresh || blocked}
                          className="text-danger hover:opacity-80 disabled:opacity-40"
                          aria-label={`Reject ${e.description}`}
                          title="Reject"
                        >
                          <XCircle size={16} />
                        </button>
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {expenses.length === 0 && (
              <tr>
                <td colSpan={canApprove ? 8 : 7} className="px-4 py-8 text-center text-text-secondary">
                  No expenses recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {addOpen && (
        <AddExpenseModal
          currency={currency}
          onClose={() => setAddOpen(false)}
          onSaved={(expense) => {
            setAddOpen(false);
            setExpenses((prev) => [expense, ...prev]);
          }}
        />
      )}
    </div>
  );
}

function AddExpenseModal({
  currency,
  onClose,
  onSaved,
}: {
  currency: string;
  onClose: () => void;
  onSaved: (expense: Expense) => void;
}) {
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash");
  const [supplier, setSupplier] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { submit: submitDurable, blocked } = useDurableMutation();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || blocked) return;
    setLoading(true);
    setError(null);
    try {
    const res = await submitDurable("EXPENSE_CREATE", "/api/expenses", "POST", {
        category,
        description,
        amount: Number(amount),
        paymentMethod,
        supplier: supplier || undefined,
        reference: reference || undefined,
      });
    setLoading(false);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not save this expense.");
      return;
    }
    onSaved({
      id: data.id,
      category,
      description,
      amount: Number(amount),
      paymentMethod,
      supplier: supplier || null,
      reference: reference || null,
      status: "PENDING_APPROVAL",
      requestedByName: "You",
      createdAt: data.createdAt,
    });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Network error. Retry the saved request to check its outcome.");
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-navy/45 backdrop-blur-[2px] p-4">
      <div role="dialog" aria-modal="true" className="card w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2>Add Expense</h2>
          <button type="button" aria-label="Close expense" onClick={onClose} className="text-text-secondary hover:text-text-primary">
            <X size={18} />
          </button>
        </div>

        {error && (
          <p className="text-sm text-danger bg-danger/5 border border-danger/20 rounded-control px-3 py-2 mb-3">
            {error}
          </p>
        )}

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="text-xs text-text-secondary">Category</label>
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              required
              placeholder="e.g. Utilities, Repairs, Supplies"
              className="w-full rounded-control border border-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-text-secondary">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              className="w-full rounded-control border border-border px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-text-secondary">Amount ({currency}, hotel setting at page load)</label>
              <input
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className="w-full rounded-control border border-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-text-secondary">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-control border border-border px-3 py-2 text-sm"
              >
                <option>Cash</option>
                <option>M-Pesa</option>
                <option>Card</option>
                <option>Bank Transfer</option>
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs text-text-secondary">Supplier (optional)</label>
            <input
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              className="w-full rounded-control border border-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-text-secondary">Reference (optional)</label>
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. receipt number"
              className="w-full rounded-control border border-border px-3 py-2 text-sm"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} className="btn-secondary flex-1">
              Cancel
            </button>
            <button type="submit" disabled={loading || blocked} className="btn-primary flex-1">
              {loading ? "Saving..." : "Submit for Approval"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}