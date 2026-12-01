import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { ProviderDecision, RefundOperation, VerifiedProviderEvidence } from "@/lib/refunds/service";

/** In-process TEST SANDBOX ONLY. Never transfers money; no app imports it.
 * Signed evidence prevents accidental mixing of operations in tests, but is not
 * proof of real provider disbursement. Do not expose this adapter in production. */
type SandboxEvidence = { payload: string; signature: string };
export function createRefundSandbox(secret: string) {
  if (secret.length < 32) throw new Error("Sandbox key must be at least 32 characters.");
  const sign = (payload: string) => createHmac("sha256", secret).update(payload).digest("hex");
  return {
    simulate(op: RefundOperation, decision: ProviderDecision): SandboxEvidence {
      const payload = JSON.stringify({ version: 1, sandbox: true, hotelId: op.hotelId, operationId: op.id, providerKey: op.providerKey, amount: op.amount, currency: op.currency, decision });
      return { payload, signature: sign(payload) };
    },
    async verify(op: RefundOperation, evidence: unknown): Promise<VerifiedProviderEvidence> {
      if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) throw new Error("Invalid sandbox evidence.");
      const value = evidence as Partial<SandboxEvidence>;
      if (typeof value.payload !== "string" || value.payload.length > 4096 || typeof value.signature !== "string" || !/^[0-9a-f]{64}$/.test(value.signature)) throw new Error("Invalid sandbox evidence.");
      const actual = Buffer.from(value.signature, "hex"), expected = Buffer.from(sign(value.payload), "hex");
      if (!timingSafeEqual(actual, expected)) throw new Error("Invalid sandbox signature.");
      let body: any;
      try { body = JSON.parse(value.payload); } catch { throw new Error("Invalid sandbox evidence."); }
      if (!body || body.version !== 1 || body.sandbox !== true || body.hotelId !== op.hotelId || body.operationId !== op.id || body.providerKey !== op.providerKey || body.amount !== op.amount || body.currency !== op.currency || !body.decision || !["SUCCEEDED", "FAILED", "UNKNOWN"].includes(body.decision.kind)) throw new Error("Sandbox evidence does not match this operation.");
      const evidenceDigest = createHash("sha256").update(value.payload).update("\n").update(value.signature).digest("hex");
      // This synthetic reference is deliberately not a durable provider record.
      return { decision: body.decision as ProviderDecision, evidenceDigest, evidenceReference: `sandbox-only:${evidenceDigest}` };
    },
  };
}
