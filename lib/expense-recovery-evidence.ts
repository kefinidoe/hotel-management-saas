import type { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { assertExpenseAmount } from "@/lib/expense-numeric-integrity";

/** Internal consistency checks for newly recorded keyed expenses. Not proof
 * against writers that can rewrite both the request and audit. Legacy records
 * have no linked audit ID and remain replayable under the original contract. */
export async function verifyExpenseReplay(tx: Prisma.TransactionClient, response: unknown, params: { hotelId: string; actorId: string; action: "EXPENSE_CREATED" | "EXPENSE_REVIEWED"; key: string; fingerprint: string; id?: string; status?: string; payload?: { category: string; description: string; amount: number; paymentMethod: string; supplier?: string; reference?: string } }): Promise<void> {
  const bad = (): never => { throw new Error("Saved expense result cannot be verified. Reconcile before retrying."); };
  if (!response || typeof response !== "object" || Array.isArray(response)) return bad();
  const r = response as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.recoveryAuditId !== "string" || !r.recoveryAuditId || (params.id && r.id !== params.id)) return bad();
  const audit = await tx.auditLog.findFirst({ where: { id: r.recoveryAuditId, hotelId: params.hotelId, userId: params.actorId, action: params.action, entity: "EXPENSE", entityId: r.id }, select: { metadata: true } });
  if (!audit || !audit.metadata || typeof audit.metadata !== "object" || Array.isArray(audit.metadata) || audit.metadata.requestKey !== params.key || audit.metadata.fingerprint !== params.fingerprint || (params.status && audit.metadata.status !== params.status)) return bad();
  if (!await assertExpenseAmount(tx, params.hotelId, r.id)) return bad();
  const expense = await tx.expense.findFirst({ where: { id: r.id, hotelId: params.hotelId } });
  if (!expense) return bad();
  if (params.status && r.status !== params.status) return bad();
  if (params.payload) {
    const p = params.payload;
    try {
      if (r.hotelId !== params.hotelId || r.requestedById !== params.actorId || r.status !== "PENDING_APPROVAL" || r.category !== p.category || r.description !== p.description || r.paymentMethod !== p.paymentMethod || r.supplier !== (p.supplier || null) || r.reference !== (p.reference || null) || typeof r.createdAt !== "string" || !Number.isFinite(Date.parse(r.createdAt)) || r.createdAt !== expense.createdAt.toISOString() || !(typeof r.amount === "string" || typeof r.amount === "number") || !new Decimal(r.amount).eq(p.amount) || expense.requestedById !== params.actorId || expense.category !== p.category || expense.description !== p.description || expense.paymentMethod !== p.paymentMethod || expense.supplier !== (p.supplier || null) || expense.reference !== (p.reference || null) || !new Decimal(expense.amount.toString()).eq(p.amount)) return bad();
    } catch { return bad(); }
  }
}
