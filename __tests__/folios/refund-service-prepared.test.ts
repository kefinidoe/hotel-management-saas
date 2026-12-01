import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { claimRefundForDispatch, reconcileRefund, reserveRefund, type RefundOperation, type RefundSource, type RefundStore, type RefundTransaction } from "@/lib/refunds/service";

// Deliberately an in-memory transactional double, not DB concurrency or provider proof.
function fixture() {
  const source: RefundSource = { id: "payment", hotelId: "hotel", folioId: "folio", amount: "100.00", currency: "KES", status: "COMPLETED", reversalOfId: null, legacyReversedAmount: "0.00" };
  let operations: RefundOperation[] = []; let events: { hotelId: string; provider: string; id: string; operationId: string; kind: string; providerReference?: string; evidenceDigest?: string; evidenceReference?: string }[] = [];
  let postings: string[] = []; let audits: string[] = []; let failAudit = false;
  const store: RefundStore = { transaction: async (fn) => {
    const ops = structuredClone(operations), ev = structuredClone(events), posts = [...postings], audit = [...audits];
    const tx: RefundTransaction = {
      lockHotel: async () => {},
      // The in-memory double does not model persisted evidence verification.
      assertOperationEvidence: async () => {},
      findByKey: async (hotel, key) => ops.find(o => o.hotelId === hotel && o.idempotencyKey === key) ?? null,
      findOperation: async (hotel, id) => ops.find(o => o.hotelId === hotel && o.id === id) ?? null,
      findSource: async (hotel, id) => hotel === source.hotelId && id === source.id ? source : null,
      availableFolioCredit: async () => "100.00",
      hasFolioAdjustment: async () => false,
      hasFolioReversal: async () => false,
      listForSource: async (hotel, id) => ops.filter(o => o.hotelId === hotel && o.originalPaymentId === id),
      insert: async op => { ops.push(structuredClone(op)); },
      transition: async (op, next, verified) => { const target = ops.find(o => o.id === op.id)!; target.state = next; target.verifiedNoDisbursement = verified; },
      appendEvent: async (op, _from, next, id, _actor, reference, proof) => { ev.push({ hotelId: op.hotelId, provider: op.provider, id, operationId: op.id, kind: next, providerReference: reference, ...proof }); },
      postSuccessfulRefund: async (op) => { if (!posts.includes(op.id)) posts.push(op.id); },
      audit: async (_op, action) => { if (failAudit) throw new Error("audit failed"); audit.push(action); },
      verifyProviderEvidence: async (_op, evidence) => { if (!evidence || typeof evidence !== "object" || !("verified" in evidence) || evidence.verified !== true) throw new Error("unverified"); return { decision: (evidence as unknown as { decision: any }).decision, evidenceDigest: "a".repeat(64), evidenceReference: "test-only:proof" }; },
      findProviderEvent: async (hotel, provider, id) => { const row = ev.find(e => e.hotelId === hotel && e.provider === provider && e.id === id); return row ? { operationId: row.operationId, kind: row.kind as any, providerReference: row.providerReference, evidenceDigest: row.evidenceDigest!, evidenceReference: row.evidenceReference! } : null; },
    };
    const result = await fn(tx); operations = ops; events = ev; postings = posts; audits = audit; return result;
  } };
  return { store, source, state: () => ({ operations, events, postings, audits }), failAudit: (value: boolean) => { failAudit = value; } };
}
const request = (amount: string, key: string) => ({ hotelId: "hotel", originalPaymentId: "payment", amount, currency: "KES", actorId: "manager", reason: "Guest credit", idempotencyKey: key, provider: "candidate" });
const evidence = (kind: "UNKNOWN" | "FAILED" | "SUCCEEDED", id: string) => ({ verified: true, decision: { kind, providerEventId: id, ...(kind === "UNKNOWN" ? {} : { providerReference: `reference-${id}` }) } });
describe("prepared refund coordinator, unwired", () => {
  it("reserves partial and full amounts, replays normalized requests and rejects conflict and excess", async () => {
    const { store } = fixture();
    const first = await reserveRefund(store, request("25.0", "key-one"));
    expect((await reserveRefund(store, request("25.00", "key-one"))).operation.id).toBe(first.operation.id);
    await expect(reserveRefund(store, request("26", "key-one"))).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    await reserveRefund(store, request("75", "key-two"));
    await expect(reserveRefund(store, request("0.01", "key-three"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
  });
  it("keeps uncertain outcomes reserved, rejects repeat dispatch, and posts success once", async () => {
    const f = fixture(), { operation } = await reserveRefund(f.store, request("100", "key-one"));
    await claimRefundForDispatch(f.store, "hotel", operation.id, "manager");
    await expect(claimRefundForDispatch(f.store, "hotel", operation.id, "manager")).rejects.toMatchObject({ code: "NOT_DISPATCHABLE" });
    await reconcileRefund(f.store, "hotel", operation.id, "manager", evidence("UNKNOWN", "event-1"));
    await expect(reserveRefund(f.store, request("1", "key-two"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    const success = evidence("SUCCEEDED", "event-2");
    expect((await reconcileRefund(f.store, "hotel", operation.id, "manager", success)).operation.state).toBe("SUCCEEDED");
    expect((await reconcileRefund(f.store, "hotel", operation.id, "manager", success)).replay).toBe(true);
    expect(f.state().postings).toEqual([operation.id]);
  });
  it("releases a failed reservation only after trusted evidence", async () => {
    const f = fixture(), { operation } = await reserveRefund(f.store, request("100", "key-one"));
    await claimRefundForDispatch(f.store, "hotel", operation.id, "manager");
    await expect(reconcileRefund(f.store, "hotel", operation.id, "manager", { verified: false })).rejects.toThrow("unverified");
    await expect(reserveRefund(f.store, request("1", "key-two"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    await reconcileRefund(f.store, "hotel", operation.id, "manager", evidence("FAILED", "failed-1"));
    expect((await reserveRefund(f.store, request("100", "key-two"))).operation.state).toBe("PENDING");
  });
  it("counts legacy reversal and rejects cross-tenant and ineligible sources", async () => {
    const f = fixture(); f.source.legacyReversedAmount = "40";
    await expect(reserveRefund(f.store, request("61", "key-one"))).rejects.toMatchObject({ code: "INSUFFICIENT_CAPACITY" });
    await expect(reserveRefund(f.store, { ...request("1", "key-one"), hotelId: "other" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    f.source.status = "PENDING";
    await expect(reserveRefund(f.store, request("1", "key-one"))).rejects.toMatchObject({ code: "INELIGIBLE_SOURCE" });
  });
  it("rolls back reservation and completed posting on strict audit failure", async () => {
    const f = fixture(); f.failAudit(true);
    await expect(reserveRefund(f.store, request("50", "key-one"))).rejects.toThrow("audit failed");
    expect(f.state().operations).toHaveLength(0);
    f.failAudit(false); const { operation } = await reserveRefund(f.store, request("50", "key-one"));
    await claimRefundForDispatch(f.store, "hotel", operation.id, "manager"); f.failAudit(true);
    await expect(reconcileRefund(f.store, "hotel", operation.id, "manager", evidence("SUCCEEDED", "success"))).rejects.toThrow("audit failed");
    expect(f.state().postings).toHaveLength(0); expect(f.state().operations[0].state).toBe("PROCESSING");
  });
  it("rejects conflicting provider event replay", async () => {
    const f = fixture(), { operation } = await reserveRefund(f.store, request("50", "key-one"));
    await claimRefundForDispatch(f.store, "hotel", operation.id, "manager");
    await reconcileRefund(f.store, "hotel", operation.id, "manager", evidence("UNKNOWN", "event"));
    await expect(reconcileRefund(f.store, "hotel", operation.id, "manager", evidence("SUCCEEDED", "event"))).rejects.toMatchObject({ code: "EVENT_CONFLICT" });
  });
});
