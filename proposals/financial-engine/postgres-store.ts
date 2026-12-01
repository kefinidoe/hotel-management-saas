import { assertFolioFinancialNumbers, assertFolioFinancialLinks } from "@/lib/financial-numeric-integrity";
import { advanceFinancialRevision, financialRevisionsEnabled } from "@/lib/financial-revision";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { validateStoredOperation, type ProviderDecision, type RefundOperation, type RefundSource, type RefundStore, type RefundTransaction, type VerifiedProviderEvidence } from "@/lib/refunds/service";

/** REVIEW-ONLY adapter. Not imported by the app, not a migration or activation.
 * The proposed schema is not complete or approved. Old application versions
 * and direct SQL can bypass the reversal guard. Do not use against a live DB.
 * Evidence verifier must authenticate a provider's local signed evidence; it
 * must never trust browser data or perform network I/O inside the transaction.
 */
type VerifyEvidence = (operation: RefundOperation, evidence: unknown) => Promise<VerifiedProviderEvidence>;
type Row = Omit<RefundOperation, "fingerprint"> & { requestFingerprint: string };
const map = ({ requestFingerprint, ...row }: Row): RefundOperation => ({ ...row, fingerprint: requestFingerprint, amount: new Prisma.Decimal(row.amount).toFixed(2) });

export function proposedPostgresRefundStore(db: PrismaClient, verify: VerifyEvidence): RefundStore {
  return { transaction: async <T>(fn: (tx: RefundTransaction) => Promise<T>) => db.$transaction(async (dbtx) => {
    const changedFolios = new Map<string, { hotelId: string; folioId: string }>();
    const markChanged = (op: RefundOperation) => changedFolios.set(JSON.stringify([op.hotelId, op.folioId]), { hotelId: op.hotelId, folioId: op.folioId });
    const find = async (field: "key" | "id", hotel: string, value: string) => {
      const invalid = field === "key"
        ? await dbtx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "RefundOperation" WHERE "hotelId"=${hotel} AND "idempotencyKey"=${value} AND amount::text IN ('NaN','Infinity','-Infinity')`
        : await dbtx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "RefundOperation" WHERE "hotelId"=${hotel} AND id=${value} AND amount::text IN ('NaN','Infinity','-Infinity')`;
      if (invalid.length) throw new Error("Refund record contains invalid amount.");
      const rows = field === "key"
        ? await dbtx.$queryRaw<Row[]>`SELECT * FROM "RefundOperation" WHERE "hotelId" = ${hotel} AND "idempotencyKey" = ${value}`
        : await dbtx.$queryRaw<Row[]>`SELECT * FROM "RefundOperation" WHERE "hotelId" = ${hotel} AND id = ${value}`;
      return rows[0] ? map(rows[0]) : null;
    };
    // These checks detect incomplete or inconsistent application-side history;
    // neither these records nor their hashes are immutable/provider proof.
    const assertOperationEvidence = async (op: RefundOperation) => {
      const events = await dbtx.$queryRaw<Array<{ hotelId: string; folioId: string; actorId: string; fromState: string | null; toState: string; eventKey: string; providerReference: string | null; evidenceDigest: string | null; evidenceReference: string | null }>>`
        SELECT "hotelId","folioId","actorId","fromState","toState","eventKey","providerReference","evidenceDigest","evidenceReference" FROM "RefundEvent" WHERE "refundOperationId"=${op.id} LIMIT 1001`;
      // Bounded defensive read; unusually long histories need manual review.
      if (events.length > 1000) throw new Error("Refund event history exceeds the review limit.");
      const reservation = events.filter(e => e.fromState === null || e.toState === "PENDING" || e.eventKey === `created:${op.id}`);
      const dispatch = events.filter(e => e.toState === "PROCESSING" || e.eventKey === `dispatch:${op.id}`);
      const baseEvent = (e: typeof events[number]) => e.hotelId === op.hotelId && e.folioId === op.folioId && e.providerReference === null && e.evidenceDigest === null && e.evidenceReference === null;
      if (reservation.length !== 1 || !baseEvent(reservation[0]) || reservation[0].actorId !== op.actorId || reservation[0].fromState !== null || reservation[0].toState !== "PENDING" || reservation[0].eventKey !== `created:${op.id}`) throw new Error("Refund reservation evidence is inconsistent.");
      const expectedDispatch = op.state !== "PENDING" && !(op.state === "FAILED" && !op.verifiedNoDisbursement);
      if ((op.state === "PENDING" && events.length !== 1) || (expectedDispatch && dispatch.length !== 1) || (!expectedDispatch && dispatch.length > 0)) throw new Error("Refund dispatch evidence is inconsistent.");
      if (dispatch.length && (!baseEvent(dispatch[0]) || dispatch[0].fromState !== "PENDING" || dispatch[0].toState !== "PROCESSING" || dispatch[0].eventKey !== `dispatch:${op.id}` || !dispatch[0].actorId)) throw new Error("Refund dispatch evidence is inconsistent.");
      const audits = await dbtx.auditLog.findMany({ where: { entity: "RefundOperation", entityId: op.id, action: { in: ["REFUND_RESERVED", "REFUND_DISPATCH_CLAIMED"] } }, select: { hotelId: true, userId: true, action: true, metadata: true }, take: 5 });
      const validAudit = (action: string, actor: string) => {
        const entries = audits.filter(a => a.action === action), entry = entries[0], metadata = entry?.metadata;
        return entries.length === 1 && entry.hotelId === op.hotelId && entry.userId === actor && !!metadata && typeof metadata === "object" && !Array.isArray(metadata) && metadata.folioId === op.folioId && metadata.originalPaymentId === op.originalPaymentId && metadata.amount === op.amount && metadata.currency === op.currency && metadata.reason === op.reason;
      };
      if (!validAudit("REFUND_RESERVED", op.actorId) || (dispatch.length ? !validAudit("REFUND_DISPATCH_CLAIMED", dispatch[0].actorId) : audits.some(a => a.action === "REFUND_DISPATCH_CLAIMED"))) throw new Error("Refund reservation or dispatch audit is inconsistent.");
    };
    const tx: RefundTransaction = {
      lockHotel: async (hotelId) => { const key = `hotel-${hotelId}-reservation-create`; await dbtx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`; },
      assertOperationEvidence,
      findByKey: (hotel, key) => find("key", hotel, key),
      findOperation: (hotel, id) => find("id", hotel, id),
      findSource: async (hotel, id) => {
        const parents = await dbtx.$queryRaw<Array<{ folioId: string }>>`SELECT "folioId" FROM "Payment" WHERE "hotelId"=${hotel} AND id=${id}`;
        if (parents[0]) {
          await assertFolioFinancialNumbers(dbtx, hotel, { folioId: parents[0].folioId });
          await assertFolioFinancialLinks(dbtx, hotel, { folioId: parents[0].folioId });
        }
        const invalidReversals = await dbtx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Payment" WHERE "hotelId"=${hotel} AND "reversalOfId"=${id} AND amount::text IN ('NaN','Infinity','-Infinity') LIMIT 1`;
        if (invalidReversals.length) throw new Error("Reversal contains invalid amount.");
        const rows = await dbtx.$queryRaw<Array<RefundSource & { amount: Prisma.Decimal; legacyReversedAmount: Prisma.Decimal; currency: string | null }>>`
          SELECT p.id, p."hotelId", p."folioId", p.amount, p.status::text AS status, p."reversalOfId", p."refundCurrency" AS currency,
            COALESCE((SELECT SUM(ABS(r.amount)) FROM "Payment" r WHERE r."hotelId" = p."hotelId" AND r."reversalOfId" = p.id),0) AS "legacyReversedAmount"
          FROM "Payment" p WHERE p."hotelId" = ${hotel} AND p.id = ${id} AND p."refundOperationId" IS NULL`;
        const row = rows[0];
        // Existing payments lack reliable currency evidence: fail closed, do not
        // infer it from a hotel's mutable currency setting or provider label.
        if (!row || !row.currency) return null;
        return { ...row, amount: row.amount.toString(), legacyReversedAmount: row.legacyReversedAmount.toString(), currency: row.currency };
      },
      // Fail closed if the proposed adjustment table is unavailable: source-only
      // capacity cannot safely coexist with an unaccounted ledger correction.
      hasFolioAdjustment: async (hotel, folio) => (await dbtx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "FolioAdjustment" WHERE "hotelId"=${hotel} AND "folioId"=${folio} LIMIT 1`).length > 0,
      hasFolioReversal: async (hotel, folio) => (await dbtx.payment.findFirst({ where: { hotelId: hotel, folioId: folio, reversalOfId: { not: null } }, select: { id: true } })) !== null,
      listForSource: async (hotel, id) => {
        const invalid = await dbtx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "RefundOperation" WHERE "hotelId"=${hotel} AND "originalPaymentId"=${id} AND amount::text IN ('NaN','Infinity','-Infinity') LIMIT 1`;
        if (invalid.length) throw new Error("Refund history contains invalid amount.");
        return (await dbtx.$queryRaw<Row[]>`SELECT * FROM "RefundOperation" WHERE "hotelId" = ${hotel} AND "originalPaymentId" = ${id}`).map(map);
      },
      availableFolioCredit: async (hotel, folio, currency) => {
        // Review-only conservative formula. Existing completed refund postings
        // are already in paid; subtract only reservations without a posting.
        // These reads run under the same hotel lock and serializable transaction.
        await assertFolioFinancialNumbers(dbtx, hotel, { folioId: folio });
        await assertFolioFinancialLinks(dbtx, hotel, { folioId: folio });
        const invalid = await dbtx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "RefundOperation" WHERE "folioId"=${folio} AND amount::text IN ('NaN','Infinity','-Infinity') LIMIT 1`;
        if (invalid.length) throw new Error("Refund history contains invalid amount.");
        const parents = await dbtx.$queryRaw<Array<{ isClosed: boolean }>>`SELECT "isClosed" FROM "Folio" WHERE id=${folio} AND "hotelId"=${hotel}`;
        if (parents.length !== 1 || parents[0].isClosed !== true) throw new Error("Closed folio required for refund capacity.");
        const foreign = await dbtx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Payment" WHERE "folioId"=${folio} AND "hotelId" IS DISTINCT FROM ${hotel} LIMIT 1`;
        if (foreign.length) throw new Error("Inconsistent payment tenant.");
        const charges = await dbtx.$queryRaw<Array<{ total: Prisma.Decimal }>>`SELECT COALESCE(SUM(total),0) AS total FROM "FolioItem" WHERE "folioId"=${folio}`;
        const allPayments = await dbtx.$queryRaw<Array<{ id: string; amount: Prisma.Decimal; status: string; refundOperationId: string | null; refundCurrency: string | null; reversalOfId: string | null; paymentMethodId: string }>>`SELECT id,amount,status::text AS status,"refundOperationId","refundCurrency","reversalOfId","paymentMethodId" FROM "Payment" WHERE "hotelId"=${hotel} AND "folioId"=${folio}`;
        const payments = allPayments.filter(p => p.status === "COMPLETED");
        // Currency on historical ledger lines is not independently established.
        // Never combine a known different currency; unknown capture remains a
        // documented blocker, not evidence this aggregate is really denominated.
        if (payments.some(p => p.amount.gt(0) && p.refundCurrency !== currency)) throw new Error("Folio payment currency is missing or inconsistent.");
        const operations = await dbtx.$queryRaw<Row[]>`SELECT * FROM "RefundOperation" WHERE "folioId"=${folio}`;
        let pending = new Prisma.Decimal(0);
        for (const row of operations) {
          const op = map(row);
          validateStoredOperation(op);
          await assertOperationEvidence(op);
          if (op.hotelId !== hotel || op.folioId !== folio || op.currency !== currency || !["PENDING", "PROCESSING", "UNKNOWN", "SUCCEEDED", "FAILED"].includes(op.state) || !new Prisma.Decimal(op.amount).gt(0) || typeof op.verifiedNoDisbursement !== "boolean" || (op.verifiedNoDisbursement && op.state !== "FAILED")) throw new Error("Inconsistent folio refund history.");
          const source = await dbtx.$queryRaw<Array<{ id: string; paymentMethodId: string }>>`SELECT id,"paymentMethodId" FROM "Payment" WHERE id=${op.originalPaymentId} AND "hotelId"=${hotel} AND "folioId"=${folio} AND status='COMPLETED' AND amount>0 AND "reversalOfId" IS NULL AND "refundOperationId" IS NULL AND "refundCurrency"=${currency}`;
          if (source.length !== 1) throw new Error("Inconsistent refund source.");
          const posts = await dbtx.$queryRaw<Array<{ amount: Prisma.Decimal; status: string; reversalOfId: string | null; paymentMethodId: string; hotelId: string; folioId: string }>>`SELECT amount,status::text AS status,"reversalOfId","paymentMethodId","hotelId","folioId" FROM "Payment" WHERE "refundOperationId"=${op.id}`;
          if (posts.some(p => p.hotelId !== hotel || p.folioId !== folio)) throw new Error("Inconsistent refund posting tenant or folio.");
          if (op.state === "SUCCEEDED" || (op.state === "FAILED" && op.verifiedNoDisbursement)) {
            const evidence = await dbtx.$queryRaw<Array<{ hotelId: string; folioId: string; actorId: string; fromState: string | null; providerReference: string | null; evidenceDigest: string | null; evidenceReference: string | null }>>`SELECT "hotelId","folioId","actorId","fromState","providerReference","evidenceDigest","evidenceReference" FROM "RefundEvent" WHERE "refundOperationId"=${op.id} AND "toState"=${op.state} LIMIT 2`;
            const audits = await dbtx.auditLog.findMany({ where: { entity: "RefundOperation", entityId: op.id, action: `REFUND_${op.state}` }, select: { hotelId: true, userId: true, metadata: true }, take: 2 });
            const event = evidence[0], audit = audits[0], metadata = audit?.metadata;
            if (evidence.length !== 1 || !event || event.hotelId !== hotel || event.folioId !== folio || !event.actorId || !["PROCESSING", "UNKNOWN"].includes(event.fromState ?? "") || !event.providerReference?.trim() || !event.evidenceDigest || !/^[0-9a-f]{64}$/.test(event.evidenceDigest) || !event.evidenceReference?.trim() || audits.length !== 1 || audit.hotelId !== hotel || audit.userId !== event.actorId || !metadata || typeof metadata !== "object" || Array.isArray(metadata) || metadata.folioId !== folio || metadata.originalPaymentId !== op.originalPaymentId || metadata.amount !== op.amount || metadata.currency !== currency || metadata.reason !== op.reason) throw new Error("Terminal refund lacks consistent evidence linkage or audit.");
          }
          if (op.state === "SUCCEEDED") {
            if (posts.length !== 1 || posts[0].status !== "COMPLETED" || posts[0].reversalOfId !== null || posts[0].paymentMethodId !== source[0].paymentMethodId || !posts[0].amount.equals(new Prisma.Decimal(op.amount).negated())) throw new Error("Inconsistent refund posting.");
          } else {
            if (posts.length) throw new Error("Unexpected refund posting.");
            if (op.state !== "FAILED" || !op.verifiedNoDisbursement) pending = pending.plus(op.amount);
          }
        }
        if (allPayments.some(p => p.refundOperationId && !operations.some(o => o.id === p.refundOperationId))) throw new Error("Orphan refund posting.");
        const paid = payments.reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));
        const credit = paid.minus(charges[0].total).minus(pending);
        if (credit.lt(0)) throw new Error("Folio refund reservations exceed ledger credit.");
        return credit.toFixed(2);
      },
      insert: async op => { await dbtx.$executeRaw`INSERT INTO "RefundOperation" (id,"hotelId","folioId","originalPaymentId",amount,currency,"actorId",reason,"idempotencyKey","requestFingerprint",provider,"providerKey",state,"verifiedNoDisbursement") VALUES (${op.id},${op.hotelId},${op.folioId},${op.originalPaymentId},${new Prisma.Decimal(op.amount)},${op.currency},${op.actorId},${op.reason},${op.idempotencyKey},${op.fingerprint},${op.provider},${op.providerKey},${op.state},false)`; markChanged(op); },
      transition: async (op, state, verified) => {
        const count = await dbtx.$executeRaw`UPDATE "RefundOperation" SET state=${state}, "verifiedNoDisbursement"=${verified}, "updatedAt"=NOW() WHERE id=${op.id} AND "hotelId"=${op.hotelId} AND state=${op.state}`;
        if (count !== 1) throw new Error("Refund state changed concurrently.");
        markChanged(op);
      },
      appendEvent: async (op, from, next, key, actorId, reference, evidence) => { await dbtx.$executeRaw`INSERT INTO "RefundEvent" (id,"refundOperationId","hotelId","folioId","actorId","fromState","toState","eventKey","providerReference","evidenceDigest","evidenceReference") VALUES (${randomUUID()},${op.id},${op.hotelId},${op.folioId},${actorId},${from},${next},${key},${reference ?? null},${evidence?.evidenceDigest ?? null},${evidence?.evidenceReference ?? null})`; markChanged(op); },
      postSuccessfulRefund: async (op) => {
        await assertFolioFinancialNumbers(dbtx, op.hotelId, { folioId: op.folioId });
        await assertFolioFinancialLinks(dbtx, op.hotelId, { folioId: op.folioId });
        // Linked negative entry is the sole impact on existing payment totals;
        // no status mutation or reuse of the unique legacy reversal link.
        const rows = await dbtx.$queryRaw<Array<{ id: string; amount: Prisma.Decimal; status: string; folioId: string; reversalOfId: string | null; paymentMethodId: string; originalMethodId: string | null }>>`
          SELECT p.id, p.amount, p.status::text AS status, p."folioId", p."reversalOfId", p."paymentMethodId", original."paymentMethodId" AS "originalMethodId"
          FROM "Payment" p LEFT JOIN "Payment" original ON original.id=${op.originalPaymentId} AND original."hotelId"=${op.hotelId} AND original."folioId"=${op.folioId}
          WHERE p."refundOperationId"=${op.id} AND p."hotelId"=${op.hotelId}`;
        if (rows[0]) {
          const p = rows[0];
          if (p.status !== "COMPLETED" || p.folioId !== op.folioId || p.reversalOfId !== null || !p.originalMethodId || p.paymentMethodId !== p.originalMethodId || !p.amount.equals(new Prisma.Decimal(op.amount).negated())) throw new Error("Existing refund posting conflicts.");
          return;
        }
        const count = await dbtx.$executeRaw`INSERT INTO "Payment" (id,"hotelId","folioId","paymentMethodId",amount,status,"cashierId","createdAt","refundOperationId") SELECT ${randomUUID()},p."hotelId",p."folioId",p."paymentMethodId",${new Prisma.Decimal(op.amount).negated()},'COMPLETED',${op.actorId},NOW(),${op.id} FROM "Payment" p WHERE p.id=${op.originalPaymentId} AND p."hotelId"=${op.hotelId} AND p."folioId"=${op.folioId} AND p.status='COMPLETED' AND p.amount>0 AND p."reversalOfId" IS NULL`;
        if (count !== 1) throw new Error("Original payment is no longer eligible.");
        markChanged(op);
      },
      audit: async (op, action, actor) => { await dbtx.auditLog.create({ data: { hotelId: op.hotelId, userId: actor, action, entity: "RefundOperation", entityId: op.id, metadata: { folioId: op.folioId, originalPaymentId: op.originalPaymentId, amount: op.amount, currency: op.currency, reason: op.reason } } }); },
      verifyProviderEvidence: verify,
      findProviderEvent: async (hotel, provider, eventId) => {
        const rows = await dbtx.$queryRaw<Array<{ operationId: string; kind: ProviderDecision["kind"]; providerReference: string | null; evidenceDigest: string | null; evidenceReference: string | null }>>`SELECT e."refundOperationId" AS "operationId",e."toState" AS kind,e."providerReference",e."evidenceDigest",e."evidenceReference" FROM "RefundEvent" e JOIN "RefundOperation" o ON o.id=e."refundOperationId" AND o."hotelId"=e."hotelId" WHERE e."hotelId"=${hotel} AND o.provider=${provider} AND e."eventKey"=${eventId}`;
        if (!rows[0]) return null;
        if (!rows[0].evidenceDigest || !rows[0].evidenceReference) throw new Error("Provider event lacks verified evidence linkage.");
        return { ...rows[0], evidenceDigest: rows[0].evidenceDigest, evidenceReference: rows[0].evidenceReference, providerReference: rows[0].providerReference ?? undefined };
      },
    };
    const result = await fn(tx);
    if (financialRevisionsEnabled()) {
      // A transaction may touch several folios belonging to the same stay.
      // Resolve all of them first, then advance each reservation once in a
      // stable order. Missing/cross-tenant folios fail the whole transaction.
      const reservations = new Map<string, { hotelId: string; reservationId: string }>();
      for (const { hotelId, folioId } of changedFolios.values()) {
        const folio = await dbtx.folio.findUnique({ where: { id_hotelId: { id: folioId, hotelId } }, select: { reservationId: true } });
        if (!folio) throw new Error("Financial revision folio not found.");
        if (folio.reservationId) reservations.set(JSON.stringify([hotelId, folio.reservationId]), { hotelId, reservationId: folio.reservationId });
      }
      for (const { hotelId, reservationId } of [...reservations.values()].sort((a, b) => a.hotelId.localeCompare(b.hotelId) || a.reservationId.localeCompare(b.reservationId))) {
        await advanceFinancialRevision(dbtx, hotelId, reservationId);
      }
    }
    return result;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 }) };
}
