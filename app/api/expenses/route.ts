import { validateIdempotencyKey, validateFinancialMutation, expenseSchema, checkInventoryContext } from "@/lib/financial-mutation-validation";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readExpenseList, InvalidExpenseListError } from "@/lib/expense-list";
import { randomUUID } from "node:crypto";
import { recordAudit } from "@/lib/audit";
import { verifyExpenseReplay } from "@/lib/expense-recovery-evidence";
import { InvalidExpenseNumericError } from "@/lib/expense-numeric-integrity";
import { mutationFingerprint, inventoryRequest } from "@/lib/inventory-idempotency";
import { parseMoney } from "@/lib/billing";
import { hasRole } from "@/lib/permissions";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";

export async function GET() {
  const tenant = await getTenantFromRoute("read");
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.ALL_STAFF);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "EXPENSES", "read");
  if (blocked) return blocked;

  let expenses: Awaited<ReturnType<typeof readExpenseList>>;
  try { expenses = await readExpenseList(prisma, tenant.hotelId, hasRole(tenant.role, ROLE_GROUPS.FINANCIAL_REPORTS) ? null : tenant.userId); }
  catch (error) {
    if (error instanceof InvalidExpenseListError) return NextResponse.json({ error: "Expense data is inconsistent. Contact an administrator before relying on this list." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }

  return NextResponse.json(
    expenses.map((e) => ({
      id: e.id,
      category: e.category,
      description: e.description,
      amount: Number(e.amount),
      paymentMethod: e.paymentMethod,
      supplier: e.supplier,
      reference: e.reference,
      status: e.status,
      requestedByName: e.requestedBy.memberships.length ? e.requestedBy.name : "Former staff",
      createdAt: e.createdAt,
    })), { headers: { "Cache-Control": "no-store" } }
  );
}

// Every expense starts as PENDING_APPROVAL, regardless of who submits it or
// what status they might try to pass in. Only an ADMIN/MANAGER approving it
// (see PATCH in [id]/route.ts) can move it to APPROVED or REJECTED -- an
// expense log nobody has to approve isn't really a control, it's a diary.
export async function POST(req: Request) {
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.ALL_STAFF);
  if (forbidden) return forbidden;
  const blocked = await requireModule(tenant.hotelId, "EXPENSES");
  if (blocked) return blocked;

  const contextMismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (contextMismatch) return contextMismatch;

  const validation = await validateFinancialMutation(req, expenseSchema, {});
  if (validation.response) return validation.response;
  const body = validation.data;
  const invalidKey = validateIdempotencyKey(req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key"), "inventory");
  if (invalidKey) return invalidKey;

  const { category, description, amount, paymentMethod, supplier, reference } = body as {
    category: string;
    description: string;
    amount: number;
    paymentMethod: string;
    supplier?: string;
    reference?: string;
  };

  let validAmount: number;
  try { validAmount = parseMoney(amount, "Expense amount"); } catch { return NextResponse.json({ error: "Expense amount is invalid." }, { status: 400 }); }
  if (![category, description, paymentMethod].every((value) => typeof value === "string" && value.trim()) ||
      (supplier != null && typeof supplier !== "string") || (reference != null && typeof reference !== "string")) {
    return NextResponse.json(
      { error: "Category, description, amount, and payment method are required." },
      { status: 400 }
    );
  }

  const key = (req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key") || "").trim();
  const fingerprint = mutationFingerprint(tenant.userId, body);
  try {
  return await inventoryRequest(req, tenant.hotelId, tenant.userId, "EXPENSE_CREATE", body, async (tx) => {
  const expense = await tx.expense.create({
    data: {
      hotelId: tenant.hotelId,
      category,
      description,
      amount: validAmount,
      paymentMethod,
      supplier: supplier || null,
      reference: reference || null,
      status: "PENDING_APPROVAL",
      requestedById: tenant.userId,
    },
  });

  const recoveryAuditId = randomUUID();
  await recordAudit({ id: recoveryAuditId, hotelId: tenant.hotelId, userId: tenant.userId, action: "EXPENSE_CREATED", entity: "EXPENSE", entityId: expense.id, metadata: { requestKey: key, fingerprint } }, tx, { strict: true });
  return { status: 201, body: { ...expense, recoveryAuditId } };
  }, { fingerprintVersion: "expense-audit-v1", expectedStatus: 201, validateReplay: (tx, response) => verifyExpenseReplay(tx, response, { hotelId: tenant.hotelId, actorId: tenant.userId, action: "EXPENSE_CREATED", key, fingerprint, payload: { category, description, amount: validAmount, paymentMethod, supplier, reference } }) });
  } catch (error) {
    if (error instanceof InvalidExpenseNumericError) return NextResponse.json({ error: "Expense amount is inconsistent. Review the record before proceeding." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
}
