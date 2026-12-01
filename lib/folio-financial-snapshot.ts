import { createHash } from "node:crypto";
import Decimal from "decimal.js";

// A transaction-set fingerprint, not a database revision: see the implementation
// register for its append-only and concurrency prerequisites.
type Charge = { id: string; total: unknown; type: string; description: string; quantity: number; unitPrice: unknown; taxRate: unknown };
type Payment = { id: string; amount: unknown; status: string; reversalOfId: string | null; reference: string | null; paymentMethodId: string };
type FinancialFolio = { id: string; isClosed: boolean; items: readonly Charge[]; payments: readonly Payment[] };

export const financialChargeSelect = { id: true, total: true, type: true, description: true, quantity: true, unitPrice: true, taxRate: true } as const;
export const financialPaymentSelect = { id: true, amount: true, status: true, reversalOfId: true, reference: true, paymentMethodId: true } as const;

function amount(value: unknown) { return new Decimal(String(value)).toFixed(2); }

export function folioFinancialFingerprint(folio: FinancialFolio): string {
  const items = folio.items.map((item) => [item.id, item.type, item.description, item.quantity,
    amount(item.unitPrice), amount(item.taxRate), amount(item.total)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const payments = folio.payments.map((payment) => [payment.id, amount(payment.amount), payment.status,
    payment.reversalOfId, payment.reference, payment.paymentMethodId]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return createHash("sha256").update(JSON.stringify(["folio-financial-v1", folio.id, folio.isClosed, items, payments])).digest("hex");
}
