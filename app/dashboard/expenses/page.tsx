import Decimal from "decimal.js";
import { roundMoneyDecimal } from "@/lib/billing";
import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import { prisma } from "@/lib/prisma";
import { readExpenseList, InvalidExpenseListError } from "@/lib/expense-list";
import ExpensesClient from "@/components/expenses/ExpensesClient";
import { requirePageRole } from "@/lib/page-auth";
import { hasRole, ROLE_GROUPS } from "@/lib/permissions";
import { reportDateKey } from "@/lib/reporting";

export const dynamic = "force-dynamic";

export default async function ExpensesPage() {
  // Expense listing is available to hotel staff, but always in a validated
  // tenant context before any Prisma query is made.
  const tenant = await requirePageRole(ROLE_GROUPS.ALL_STAFF, "EXPENSES");

  let expenses: Awaited<ReturnType<typeof readExpenseList>>;
  try { expenses = await readExpenseList(prisma, tenant.hotelId, hasRole(tenant.role, ROLE_GROUPS.FINANCIAL_REPORTS) ? null : tenant.userId); }
  catch (error) {
    if (error instanceof InvalidExpenseListError) return <div role="alert"><h1>Expenses unavailable</h1><p>Expense data is inconsistent. Contact an administrator before relying on this list.</p></div>;
    throw error;
  }

  const initialExpenses = expenses.map((e) => ({
    id: e.id,
    category: e.category,
    description: e.description,
    amount: Number(e.amount),
    paymentMethod: e.paymentMethod,
    supplier: e.supplier,
    reference: e.reference,
    status: e.status,
    // User is global identity data. Do not disclose its name unless it has a
    // membership in the active hotel.
    requestedByName: e.requestedBy.memberships.length > 0 ? e.requestedBy.name : "Former staff",
    createdAt: e.createdAt.toISOString(),
  }));

  return (
    <DurableMutationProvider hotelId={tenant.hotelId} actorId={tenant.userId}>
    <ExpensesClient
      currency={tenant.hotel.currency}
      initialExpenses={initialExpenses}
      currentMonth={reportDateKey(new Date()).slice(0, 7)}
      currentUserRole={tenant.role}
    />
    </DurableMutationProvider>
  );
}
