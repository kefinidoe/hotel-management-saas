import "server-only";
import {
  claimRefundForDispatch, reconcileRefund, reserveRefund, validateStoredOperation, validateRecordedTerminal, sameRefundIdentity, RefundError,
  type CreateRefundInput, type RefundOperation, type RefundState, type RefundStore,
} from "@/lib/refunds/service";

/** REVIEW ONLY: no route or production provider imports this module. The caller
 * must authenticate/authorize, bind the tenant, actor, original capture,
 * provider account and currency on the server, and enforce origin/entitlement.
 * No provider I/O is performed while holding the database transaction. */
export interface ProposedRefundProvider {
  dispatch(operation: RefundOperation): Promise<unknown>;
  lookup(operation: RefundOperation): Promise<unknown>;
}
export type RefundWorkflowResult = {
  operationId: string;
  // UNCONFIRMED is a response classification, not a persisted refund state.
  status: RefundState | "UNCONFIRMED";
  replay: boolean;
};

/** The caller may retry the exact reservation request using the same key. Only
 * a successfully committed claim can dispatch; any already claimed operation
 * is never sent again, even if its first process crashed before sending. */
export async function initiateProposedRefund(store: RefundStore, provider: ProposedRefundProvider, input: CreateRefundInput): Promise<RefundWorkflowResult> {
  const reserved = await reserveRefund(store, input);
  if (reserved.operation.state !== "PENDING") return { operationId: reserved.operation.id, status: reserved.operation.state === "FAILED" && !reserved.operation.verifiedNoDisbursement ? "UNCONFIRMED" : reserved.operation.state, replay: true };
  let claimed: RefundOperation;
  try {
    claimed = await claimRefundForDispatch(store, input.hotelId, reserved.operation.id, input.actorId);
  } catch (error) {
    if (error instanceof RefundError && error.code === "NOT_DISPATCHABLE") {
      return { operationId: reserved.operation.id, status: "UNCONFIRMED", replay: reserved.replay };
    }
    // A failed/ambiguous DB claim is not permission to call the provider.
    throw error;
  }
  // A binding change between reservation and claim must never reach a provider.
  if (!sameRefundIdentity(claimed, reserved.operation)) throw new RefundError("INVALID_LEDGER", "Refund identity changed before dispatch.");
  try {
    const evidence = await provider.dispatch(claimed);
    const result = await reconcileRefund(store, input.hotelId, claimed.id, input.actorId, evidence, claimed);
    return { operationId: claimed.id, status: result.operation.state, replay: reserved.replay };
  } catch {
    // This includes lost responses, unverifiable evidence and a failed commit
    // after a provider response. The PROCESSING claim retains capacity. Never
    // fabricate an UNKNOWN provider event or retry the external dispatch.
    return { operationId: claimed.id, status: "UNCONFIRMED", replay: reserved.replay };
  }
}

/** Recovery is lookup-only. A PENDING operation has not been claimed, so it is
 * not looked up or dispatched here. A missing/ambiguous lookup never releases
 * capacity. Provider evidence is verified again inside the atomic transaction. */
export async function recoverProposedRefund(store: RefundStore, provider: ProposedRefundProvider, hotelId: string, operationId: string, actorId: string, binding?: RefundOperation): Promise<RefundWorkflowResult> {
  for (const value of [hotelId, operationId, actorId]) {
    if (typeof value !== "string" || value.length < 1 || value.length > 200 || value.trim() !== value || /[\x00-\x1f\x7f]/.test(value)) throw new RefundError("INVALID_REQUEST", "Invalid recovery context.");
  }
  const operation = await store.transaction(async tx => {
    await tx.lockHotel(hotelId);
    const op = await tx.findOperation(hotelId, operationId);
    if (!op || op.hotelId !== hotelId) throw new RefundError("NOT_FOUND", "Refund not found.");
    validateStoredOperation(op);
    if (op.id !== operationId) throw new RefundError("INVALID_LEDGER", "Refund operation identity is inconsistent.");
    if (binding && !sameRefundIdentity(op, binding)) throw new RefundError("INVALID_LEDGER", "Refund identity changed before lookup.");
    await validateRecordedTerminal(tx, op);
    return op;
  });
  if (operation.state !== "PROCESSING" && operation.state !== "UNKNOWN") return { operationId: operation.id, status: operation.state === "FAILED" && !operation.verifiedNoDisbursement ? "UNCONFIRMED" : operation.state, replay: true };
  try {
    const evidence = await provider.lookup(operation);
    const result = await reconcileRefund(store, hotelId, operationId, actorId, evidence, operation);
    return { operationId, status: result.operation.state, replay: result.replay };
  } catch {
    return { operationId, status: "UNCONFIRMED", replay: false };
  }
}
