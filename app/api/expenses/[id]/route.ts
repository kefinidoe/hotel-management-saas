import { validateFinancialMutation, expenseReviewSchema, checkInventoryContext } from "@/lib/financial-mutation-validation";
import { randomUUID } from "node:crypto";
import { verifyExpenseReplay } from "@/lib/expense-recovery-evidence";
import { mutationFingerprint, inventoryRequest } from "@/lib/inventory-idempotency";
import type { Prisma } from "@prisma/client";
import { assertExpenseAmount, InvalidExpenseNumericError } from "@/lib/expense-numeric-integrity";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { getTenantFromRoute, requireRole, ROLE_GROUPS, requireModule } from "@/lib/authz";

// Approve or reject a pending expense within the active hotel only.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const tenant = await getTenantFromRoute();
  if (tenant instanceof NextResponse) return tenant;

  const forbidden = requireRole(tenant.role, ROLE_GROUPS.MANAGEMENT);
  if (forbidden) return forbidden;

  const blocked = await requireModule(tenant.hotelId, "EXPENSES");
  if (blocked) return blocked;

  const contextMismatch = checkInventoryContext(req, tenant.hotelId, tenant.userId);
  if (contextMismatch) return contextMismatch;

  const validation = await validateFinancialMutation(req, expenseReviewSchema, { id });
  if (validation.response) return validation.response;
  const body = validation.data;

  const status = (body as { status?: unknown } | null)?.status;
  if (status !== "APPROVED" && status !== "REJECTED") {
    return NextResponse.json({ error: "status must be APPROVED or REJECTED." }, { status: 400 });
  }

  const keyed = req.headers.has("idempotency-key") || req.headers.has("x-idempotency-key");
  const key = (req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key") || "").trim();
  const fingerprint = mutationFingerprint(tenant.userId, { id, status });
  const perform = async (tx: Prisma.TransactionClient) => {
    const result = await tx.expense.updateMany({
      where: { id, hotelId: tenant.hotelId, status: "PENDING_APPROVAL" },
      data: { status },
    });
    if (result.count === 0) {
      const expense = await tx.expense.findFirst({ where: { id, hotelId: tenant.hotelId }, select: { id: true, status: true } });
      return expense ? { status: 400, body: { error: "This expense has already been reviewed." } } : { status: 404, body: { error: "Expense not found." } };
    }
    if (!await assertExpenseAmount(tx, tenant.hotelId, id)) throw new InvalidExpenseNumericError("Expense disappeared during review.");
    const expense = await tx.expense.findFirst({ where: { id, hotelId: tenant.hotelId } });
    if (!expense) throw new Error("Updated expense could not be read.");
    const recoveryAuditId = keyed ? randomUUID() : undefined;
    await recordAudit({ id: recoveryAuditId, hotelId: tenant.hotelId, userId: tenant.userId, action: "EXPENSE_REVIEWED", entity: "EXPENSE", entityId: id, metadata: keyed ? { status, requestKey: key, fingerprint } : { status } }, tx, { strict: true });
    return { status: 200, body: keyed ? { id: expense.id, status: expense.status, recoveryAuditId } : expense };
  };
  // Legacy headerless clients retain their previous behavior. Keyed callers get
  // actor- and expense-bound replay committed with the decision and audit.
  try {
  if (keyed) {
    return await inventoryRequest(req, tenant.hotelId, tenant.userId, "EXPENSE_REVIEW", { id, status }, perform, { fingerprintVersion: "expense-audit-v1", expectedStatus: 200, validateReplay: (tx, response) => verifyExpenseReplay(tx, response, { hotelId: tenant.hotelId, actorId: tenant.userId, action: "EXPENSE_REVIEWED", key, fingerprint, id, status }) });
  }
  const outcome = await prisma.$transaction(perform, { maxWait: 10_000, timeout: 30_000 });
  return NextResponse.json(outcome.body, { status: outcome.status });
  } catch (error) {
    if (error instanceof InvalidExpenseNumericError) return NextResponse.json({ error: "Expense amount is inconsistent. Review the record before proceeding." }, { status: 409, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
}
