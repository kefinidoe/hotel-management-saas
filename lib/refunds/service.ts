import "server-only";
import { createHash, randomUUID } from "node:crypto";
import Decimal from "decimal.js";

/**
 * Prepared application-side refund coordinator. NOT CONNECTED TO LIVE ROUTES.
 * This is not safe to activate without an independently reviewed durable store,
 * DB-enforced all-writer capacity invariants, provider verifier, authorization,
 * posting/revision policy and protected-route approval. No provider is supplied.
 */
export type RefundState = "PENDING" | "PROCESSING" | "UNKNOWN" | "SUCCEEDED" | "FAILED";
export interface RefundOperation {
  id: string; hotelId: string; folioId: string; originalPaymentId: string;
  amount: string; currency: string; actorId: string; reason: string;
  idempotencyKey: string; fingerprint: string; provider: string; providerKey: string;
  state: RefundState; verifiedNoDisbursement: boolean;
}
export interface RefundSource {
  id: string; hotelId: string; folioId: string; amount: string;
  status: string; reversalOfId: string | null; currency: string;
  legacyReversedAmount: string;
}
export type ProviderDecision =
  | { kind: "SUCCEEDED"; providerEventId: string; providerReference: string }
  | { kind: "FAILED"; providerEventId: string; providerReference: string }
  | { kind: "UNKNOWN"; providerEventId: string; providerReference?: string };
/** Reference must identify immutable, access-controlled evidence retained by a
 * trusted provider adapter. A digest alone does not prove disbursement. */
export type VerifiedProviderEvidence = { decision: ProviderDecision; evidenceDigest: string; evidenceReference: string };

/**
 * A store must run the callback in one serializable transaction, acquire the
 * SAME lock used by all writers including legacy full reversal, persist the
 * operation/event/posting and strict audit atomically, enforce tenant-linked
 * constraints and idempotency, and expose only trusted provider verification.
 * Implementations MUST fail closed if any guarantee is unavailable.
 */
export interface RefundTransaction {
  lockHotel(hotelId: string): Promise<void>;
  findByKey(hotelId: string, key: string): Promise<RefundOperation | null>;
  findOperation(hotelId: string, id: string): Promise<RefundOperation | null>;
  findSource(hotelId: string, paymentId: string): Promise<RefundSource | null>;
  /** Verify reservation and dispatch evidence under the same transaction lock. */
  assertOperationEvidence(operation: RefundOperation): Promise<void>;
  listForSource(hotelId: string, paymentId: string): Promise<RefundOperation[]>;
  /** Validated closed-folio ledger credit less unposted reservations; not provider proof. */
  availableFolioCredit(hotelId: string, folioId: string, currency: string): Promise<string>;
  /** Conservative review-only exclusion until adjustment/refund accounting is approved. */
  hasFolioAdjustment(hotelId: string, folioId: string): Promise<boolean>;
  /** Conservative until shared reversal/refund folio accounting is approved. */
  hasFolioReversal(hotelId: string, folioId: string): Promise<boolean>;
  insert(operation: RefundOperation): Promise<void>;
  transition(operation: RefundOperation, next: RefundState, verifiedNoDisbursement: boolean): Promise<void>;
  /** Append-only, duplicate event IDs reject unless previously reconciled identically. */
  appendEvent(operation: RefundOperation, from: RefundState | null, next: RefundState, eventId: string, actorId: string, reference?: string, evidence?: Pick<VerifiedProviderEvidence, "evidenceDigest" | "evidenceReference">): Promise<void>;
  /** Create exactly one linked completed negative payment, or verify an identical existing one. */
  postSuccessfulRefund(operation: RefundOperation, providerReference: string): Promise<void>;
  audit(operation: RefundOperation, action: string, actorId: string): Promise<void>;
  /** Local, non-network verification of previously obtained provider evidence; FAILED must prove final non-disbursement, not merely a generic decline. */
  verifyProviderEvidence(operation: RefundOperation, evidence: unknown): Promise<VerifiedProviderEvidence>;
  findProviderEvent(hotelId: string, provider: string, eventId: string): Promise<{ operationId: string; kind: ProviderDecision["kind"]; providerReference?: string; evidenceDigest: string; evidenceReference: string } | null>;
}
export interface RefundStore {
  transaction<T>(fn: (tx: RefundTransaction) => Promise<T>): Promise<T>;
}
export class RefundError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "RefundError"; }
}
function fail(code: string, message: string): never { throw new RefundError(code, message); }
function identifier(value: string, label: string, max = 200) {
  if (typeof value !== "string" || value.trim() !== value || value.length < 1 || value.length > max || /[\x00-\x1f\x7f]/.test(value)) fail("INVALID_REQUEST", `Invalid ${label}.`);
  return value;
}
function positiveMoney(value: string): Decimal {
  if (typeof value !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) fail("INVALID_AMOUNT", "Invalid refund amount.");
  const amount = new Decimal(value);
  if (amount.lte(0) || amount.gt("99999999.99")) fail("INVALID_AMOUNT", "Invalid refund amount.");
  return amount;
}
function nonNegativeMoney(value: string): Decimal {
  if (typeof value !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) fail("INVALID_LEDGER", "Invalid ledger amount.");
  const amount = new Decimal(value);
  if (amount.gt("99999999.99")) fail("INVALID_LEDGER", "Invalid ledger amount.");
  return amount;
}
/** Do not dispatch or reconcile a mutated reservation merely because a key
 * lookup succeeded. This detects corruption, not malicious writers able to
 * rewrite both the operation and its fingerprint. */
export function sameRefundIdentity(a: RefundOperation, b: RefundOperation): boolean {
  return a.id === b.id && a.hotelId === b.hotelId && a.folioId === b.folioId && a.originalPaymentId === b.originalPaymentId && a.amount === b.amount && a.currency === b.currency && a.actorId === b.actorId && a.reason === b.reason && a.idempotencyKey === b.idempotencyKey && a.fingerprint === b.fingerprint && a.provider === b.provider && a.providerKey === b.providerKey;
}
export function validateStoredOperation(op: RefundOperation): void {
  identifier(op.id, "operation"); identifier(op.hotelId, "hotel"); identifier(op.folioId, "folio");
  identifier(op.originalPaymentId, "payment"); identifier(op.actorId, "actor");
  identifier(op.idempotencyKey, "idempotency key", 128); identifier(op.provider, "provider", 100);
  identifier(op.reason, "reason", 2000);
  if (op.idempotencyKey.length < 4 || op.reason.length < 5 || !/^[A-Z]{3}$/.test(op.currency) || op.providerKey !== op.id || typeof op.verifiedNoDisbursement !== "boolean" || !["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"].includes(op.state) || (op.verifiedNoDisbursement && op.state !== "FAILED")) fail("INVALID_LEDGER", "Refund operation is inconsistent.");
  const canonical = positiveMoney(op.amount).toFixed(2);
  const expected = createHash("sha256").update(JSON.stringify(["refund-v1", op.hotelId, op.originalPaymentId, canonical, op.currency, op.actorId, op.reason, op.provider])).digest("hex");
  if (op.amount !== canonical || op.fingerprint !== expected) fail("INVALID_LEDGER", "Refund operation identity is inconsistent.");
}
/** Check terminal ledger linkage before presenting a recorded terminal state.
 * This verifies internal consistency only, not independent provider proof. */
export async function validateRecordedTerminal(tx: RefundTransaction, op: RefundOperation): Promise<void> {
  await tx.assertOperationEvidence(op);
  if (op.state === "SUCCEEDED" || (op.state === "FAILED" && op.verifiedNoDisbursement)) {
    nonNegativeMoney(await tx.availableFolioCredit(op.hotelId, op.folioId, op.currency));
  }
}
export interface CreateRefundInput {
  hotelId: string; originalPaymentId: string; amount: string; currency: string;
  actorId: string; reason: string; idempotencyKey: string; provider: string;
  /** Caller-supplied route binding, enforced again under the lock. */
  expectedFolioId?: string;
}
export async function reserveRefund(store: RefundStore, input: CreateRefundInput): Promise<{ operation: RefundOperation; replay: boolean }> {
  const hotelId = identifier(input.hotelId, "hotel");
  const paymentId = identifier(input.originalPaymentId, "payment");
  const expectedFolioId = input.expectedFolioId === undefined ? undefined : identifier(input.expectedFolioId, "folio");
  const actorId = identifier(input.actorId, "actor");
  const key = identifier(input.idempotencyKey, "idempotency key", 128);
  if (key.length < 4) fail("INVALID_REQUEST", "Invalid idempotency key.");
  const reason = identifier(input.reason, "reason", 2000);
  if (reason.length < 5) fail("INVALID_REQUEST", "Refund reason is too short.");
  const provider = identifier(input.provider, "provider", 100);
  if (!/^[A-Z]{3}$/.test(input.currency)) fail("INVALID_REQUEST", "Invalid currency.");
  const amount = positiveMoney(input.amount).toFixed(2);
  const fingerprint = createHash("sha256").update(JSON.stringify(["refund-v1", hotelId, paymentId, amount, input.currency, actorId, reason, provider])).digest("hex");
  return store.transaction(async (tx) => {
    await tx.lockHotel(hotelId);
    const prior = await tx.findByKey(hotelId, key);
    if (prior) {
      validateStoredOperation(prior);
      if (expectedFolioId && prior.folioId !== expectedFolioId) fail("NOT_FOUND", "Payment not found.");
      if (prior.fingerprint !== fingerprint) fail("IDEMPOTENCY_CONFLICT", "The idempotency key was used for a different refund.");
      await validateRecordedTerminal(tx, prior);
      return { operation: prior, replay: true };
    }
    const source = await tx.findSource(hotelId, paymentId);
    if (!source || source.hotelId !== hotelId || source.id !== paymentId || (expectedFolioId && source.folioId !== expectedFolioId)) fail("NOT_FOUND", "Payment not found.");
    if (await tx.hasFolioAdjustment(hotelId, source.folioId)) fail("ADJUSTED_FOLIO", "Resolve folio adjustments before reserving a refund.");
    if (await tx.hasFolioReversal(hotelId, source.folioId)) fail("REVERSAL_CONFLICT", "Resolve folio reversals before reserving a refund.");
    if (source.status !== "COMPLETED" || source.reversalOfId || source.currency !== input.currency) fail("INELIGIBLE_SOURCE", "Payment is not eligible for refund.");
    const original = positiveMoney(source.amount);
    let reserved = nonNegativeMoney(source.legacyReversedAmount);
    const existing = await tx.listForSource(hotelId, paymentId);
    for (const op of existing) {
      if (op.hotelId !== hotelId || op.originalPaymentId !== paymentId || op.folioId !== source.folioId || op.currency !== input.currency || !["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"].includes(op.state)) fail("INVALID_LEDGER", "Refund history is inconsistent.");
      const priorAmount = positiveMoney(op.amount);
      if (op.state !== "FAILED" || !op.verifiedNoDisbursement) reserved = reserved.plus(priorAmount);
    }
    if (reserved.gt(original)) fail("INVALID_LEDGER", "Refund reservations exceed the original payment.");
    if (new Decimal(amount).gt(original.minus(reserved))) fail("INSUFFICIENT_CAPACITY", "Refund amount exceeds the remaining refundable balance.");
    const availableCredit = nonNegativeMoney(await tx.availableFolioCredit(hotelId, source.folioId, input.currency));
    if (new Decimal(amount).gt(availableCredit)) fail("INSUFFICIENT_FOLIO_CREDIT", "Refund exceeds the unreserved closed-folio credit.");
    const id = randomUUID();
    const operation: RefundOperation = { id, hotelId, folioId: source.folioId, originalPaymentId: paymentId, amount, currency: input.currency, actorId, reason, idempotencyKey: key, fingerprint, provider, providerKey: id, state: "PENDING", verifiedNoDisbursement: false };
    await tx.insert(operation);
    await tx.appendEvent(operation, null, "PENDING", `created:${id}`, actorId);
    await tx.audit(operation, "REFUND_RESERVED", actorId);
    return { operation, replay: false };
  });
}

/** Claim exactly once before an external request. Never resend after a crash or
 * uncertain result: reconcile by providerKey using independently verified evidence. */
export async function claimRefundForDispatch(store: RefundStore, hotelId: string, operationId: string, actorId: string): Promise<RefundOperation> {
  identifier(hotelId, "hotel"); identifier(operationId, "operation"); identifier(actorId, "actor");
  return store.transaction(async (tx) => {
    await tx.lockHotel(hotelId);
    const op = await tx.findOperation(hotelId, operationId);
    if (!op || op.hotelId !== hotelId) fail("NOT_FOUND", "Refund not found.");
    validateStoredOperation(op);
    if (op.id !== operationId) fail("INVALID_LEDGER", "Refund operation identity is inconsistent.");
    await tx.assertOperationEvidence(op);
    if (op.state !== "PENDING") fail("NOT_DISPATCHABLE", "Refund is already claimed or resolved; reconcile its status instead.");
    const source = await tx.findSource(hotelId, op.originalPaymentId);
    if (!source || source.hotelId !== hotelId || source.id !== op.originalPaymentId || source.folioId !== op.folioId || source.status !== "COMPLETED" || source.reversalOfId !== null || source.currency !== op.currency) fail("INVALID_LEDGER", "Refund source is no longer eligible.");
    if (await tx.hasFolioAdjustment(hotelId, op.folioId) || await tx.hasFolioReversal(hotelId, op.folioId)) fail("INVALID_LEDGER", "Refund folio has a conflicting mutation.");
    const history = await tx.listForSource(hotelId, op.originalPaymentId);
    let reserved = nonNegativeMoney(source.legacyReversedAmount);
    let matching = 0;
    for (const item of history) {
      validateStoredOperation(item);
      if (item.hotelId !== hotelId || item.originalPaymentId !== source.id || item.folioId !== op.folioId || item.currency !== op.currency) fail("INVALID_LEDGER", "Refund history is inconsistent.");
      if (item.id === op.id) { matching++; if (item.fingerprint !== op.fingerprint || item.state !== op.state) fail("INVALID_LEDGER", "Refund reservation is inconsistent."); }
      if (item.state !== "FAILED" || !item.verifiedNoDisbursement) reserved = reserved.plus(positiveMoney(item.amount));
    }
    if (matching !== 1 || reserved.gt(positiveMoney(source.amount))) fail("INVALID_LEDGER", "Refund source capacity is inconsistent.");
    // Includes this pending reservation. A deficit means the folio changed
    // after reservation and must never be sent until manually investigated.
    nonNegativeMoney(await tx.availableFolioCredit(hotelId, op.folioId, op.currency));
    await tx.transition(op, "PROCESSING", false);
    await tx.appendEvent(op, "PENDING", "PROCESSING", `dispatch:${op.id}`, actorId);
    await tx.audit(op, "REFUND_DISPATCH_CLAIMED", actorId);
    return { ...op, state: "PROCESSING" };
  });
}

/** No provider call or proof is simulated. Verifier and event identity must be
 * supplied by a real trusted adapter; every resolved outcome is atomic with audit. */
export async function reconcileRefund(store: RefundStore, hotelId: string, operationId: string, actorId: string, evidence: unknown, expectedOperation?: RefundOperation): Promise<{ operation: RefundOperation; replay: boolean }> {
  identifier(hotelId, "hotel"); identifier(operationId, "operation"); identifier(actorId, "actor");
  return store.transaction(async (tx) => {
    await tx.lockHotel(hotelId);
    const op = await tx.findOperation(hotelId, operationId);
    if (!op || op.hotelId !== hotelId) fail("NOT_FOUND", "Refund not found.");
    validateStoredOperation(op);
    if (op.id !== operationId || (expectedOperation && !sameRefundIdentity(op, expectedOperation))) fail("INVALID_LEDGER", "Refund operation identity is inconsistent.");
    await tx.assertOperationEvidence(op);
    const verified = await tx.verifyProviderEvidence(op, evidence);
    if (!verified || typeof verified.evidenceDigest !== "string" || !/^[0-9a-f]{64}$/.test(verified.evidenceDigest)) fail("INVALID_EVIDENCE", "Provider evidence is invalid.");
    identifier(verified.evidenceReference, "evidence reference", 500);
    const result = verified.decision;
    if (!result || !["SUCCEEDED", "FAILED", "UNKNOWN"].includes(result.kind)) fail("INVALID_EVIDENCE", "Provider evidence is invalid.");
    const eventId = identifier(result.providerEventId, "provider event", 200);
    if (result.kind !== "UNKNOWN") identifier(result.providerReference, "provider reference", 200);
    else if (result.providerReference !== undefined) identifier(result.providerReference, "provider reference", 200);
    const previous = await tx.findProviderEvent(hotelId, op.provider, eventId);
    if (previous) {
      if (previous.operationId !== op.id || previous.kind !== result.kind || previous.providerReference !== result.providerReference || previous.evidenceDigest !== verified.evidenceDigest || previous.evidenceReference !== verified.evidenceReference) fail("EVENT_CONFLICT", "Provider event was already used for a different outcome or evidence.");
      await validateRecordedTerminal(tx, op);
      return { operation: op, replay: true };
    }
    if (op.state !== "PROCESSING" && op.state !== "UNKNOWN") fail("INVALID_TRANSITION", "Refund is not awaiting reconciliation.");
    const fromState = op.state;
    if (result.kind === "SUCCEEDED") await tx.postSuccessfulRefund(op, result.providerReference);
    await tx.transition(op, result.kind, result.kind === "FAILED");
    await tx.appendEvent(op, fromState, result.kind, eventId, actorId, result.providerReference, { evidenceDigest: verified.evidenceDigest, evidenceReference: verified.evidenceReference });
    await tx.audit(op, `REFUND_${result.kind}`, actorId);
    return { operation: { ...op, state: result.kind, verifiedNoDisbursement: result.kind === "FAILED" }, replay: false };
  });
}
