import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { signSettlement, signReversal, signCorrection, signCheckout } from "@/proposals/financial-engine/actor-capability/settlement-signature.mjs";

// Experimental opt-in only. This protects selected paths from a SQL-only writer, not
// from compromise of the application signer or privileged database owners.
const expectedSourceHashes = {
  settlement: "63040ab1fc21bf2159f6a1c981765834293b728bf96037c7c2f48e556911a409",
  reversal: "f26dfb8c3b222b6c87f93af88fa257453655a8dfd9bc640ae0a68ecf6f5b72b8",
  correction: "6bc7be4a46ee784ddeefd488850c83e660c0846b754930af62f8eeeee3f9639a",
  checkout: "3d71bdb4592b65e1fa8874e41f3241d5321586feb2c62a93f928bd64cf77fee9",
} as const;
export class SettlementCapabilityUnavailable extends Error {
  constructor() { super("Signed financial authorization is unavailable."); }
}
type Claim = { paymentId:string; hotelId:string; actorId:string; folioId:string; methodId:string; amount:string; reference:string|null; idempotencyKey:string|null; requestFingerprint:string|null; reason:string };
type ReversalClaim = {paymentId:string; hotelId:string; actorId:string; folioId:string; methodId:string; amount:string; originalId:string; reason:string; idempotencyKey:string|null; requestFingerprint:string|null};
type CorrectionClaim = {correctionId:string; hotelId:string; actorId:string; folioId:string; sourceId:string; postingId:string; amount:string; reason:string; idempotencyKey:string; requestFingerprint:string};
type CheckoutClaim = {reservationId:string; hotelId:string; actorId:string; action:string; balances:Array<{folioId:string; balance:string; wasClosed:boolean}>; reason:string|null; idempotencyKey:string|null; requestFingerprint:string|null};
async function prepare(tx: Prisma.TransactionClient, action: "settlement" | "reversal" | "correction" | "checkout", claim: Claim | ReversalClaim | CorrectionClaim | CheckoutClaim): Promise<void> {
  const mode = action === "settlement" ? process.env.FINANCIAL_SETTLEMENT_CAPABILITY_REQUIRED : action === "reversal" ? process.env.FINANCIAL_REVERSAL_CAPABILITY_REQUIRED : action === "correction" ? process.env.FINANCIAL_CORRECTION_CAPABILITY_REQUIRED : process.env.FINANCIAL_CHECKOUT_CAPABILITY_REQUIRED;
  if (mode === undefined || mode === "false") return;
  if (mode !== "true") throw new SettlementCapabilityUnavailable();
  const secret = process.env.FINANCIAL_SETTLEMENT_SIGNING_KEY;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) throw new SettlementCapabilityUnavailable();
  const trigger = action === "settlement" ? "Payment_01_signed_settlement_prototype" : action === "reversal" ? "Payment_02_signed_reversal_prototype" : action === "correction" ? "FolioAdjustment_01_signed_correction_prototype" : "Reservation_signed_checkout_prototype";
  const table = action === "correction" ? "FolioAdjustment" : action === "checkout" ? "Reservation" : "Payment";
  const triggerType = action === "checkout" ? 17 : 7;
  const functionName = action === "settlement" ? "guard_settlement" : action === "reversal" ? "guard_reversal" : action === "correction" ? "guard_correction" : "guard_checkout";
  const rows = await tx.$queryRaw<Array<{ source:string; valid:boolean }>>`
    SELECT p.prosrc AS source,
      (p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']::text[]
       AND t.tgenabled IN ('O','A') AND t.tgtype=${triggerType} AND NOT t.tgisinternal AND (CASE WHEN ${action}='checkout' THEN t.tgdeferrable AND t.tginitdeferred ELSE NOT t.tgdeferrable END)
       AND current_setting('session_replication_role')='origin' AND current_user=session_user
       AND NOT pg_has_role(current_user,(SELECT datdba FROM pg_database WHERE datname=current_database()),'MEMBER')
       AND NOT pg_has_role(current_user,cn.nspowner,'MEMBER')
       AND NOT pg_has_role(current_user,n.nspowner,'MEMBER')
       AND NOT pg_has_role(current_user,p.proowner,'MEMBER')
       AND NOT pg_has_role(current_user,c.relowner,'MEMBER')
       AND NOT pg_has_role(current_user,k.relowner,'MEMBER')
       AND NOT has_schema_privilege(current_user,n.oid,'CREATE')
       AND NOT has_schema_privilege(current_user,'public','CREATE')
       AND NOT has_table_privilege(current_user,k.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
       AND NOT has_any_column_privilege(current_user,k.oid,'SELECT,INSERT,UPDATE')
       AND NOT has_table_privilege(current_user,c.oid,'TRIGGER')
       AND NOT EXISTS (SELECT 1 FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER') AND (r.rolsuper OR r.rolcreaterole OR r.rolbypassrls))) AS valid
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
    JOIN pg_namespace cn ON cn.oid=c.relnamespace
    JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_class k ON k.relnamespace=n.oid AND k.relname='key_material' AND k.relkind='r'
    WHERE cn.nspname='public' AND c.relname=${table} AND t.tgname=${trigger}
      AND n.nspname='financial_capability_private' AND p.proname=${functionName}`;
  if (rows.length !== 1 || !rows[0].valid || createHash("sha256").update(rows[0].source).digest("hex") !== expectedSourceHashes[action]) throw new SettlementCapabilityUnavailable();
  const expires = Math.floor(Date.now() / 1000) + 20;
  const signature = action === "settlement" ? signSettlement(Buffer.from(secret,"hex"), { ...claim as Claim, expires }) : action === "reversal" ? signReversal(Buffer.from(secret,"hex"), { ...claim as ReversalClaim, expires }) : action === "correction" ? signCorrection(Buffer.from(secret,"hex"), { ...claim as CorrectionClaim, expires }) : signCheckout(Buffer.from(secret,"hex"), { ...claim as CheckoutClaim, expires });
  const expirySetting = action === "settlement" ? "app.settlement_expires" : action === "reversal" ? "app.reversal_expires" : action === "correction" ? "app.correction_expires" : "app.checkout_expires";
  const signatureSetting = action === "settlement" ? "app.settlement_signature" : action === "reversal" ? "app.reversal_signature" : action === "correction" ? "app.correction_signature" : "app.checkout_signature";
  await tx.$queryRaw`SELECT set_config(${expirySetting},${String(expires)},true), set_config(${signatureSetting},${signature},true)`;
}
export const prepareSettlementCapability = (tx: Prisma.TransactionClient, claim: Claim) => prepare(tx, "settlement", claim);
export const prepareReversalCapability = (tx: Prisma.TransactionClient, claim: ReversalClaim) => prepare(tx, "reversal", claim);

export const prepareCorrectionCapability = (tx: Prisma.TransactionClient, claim: CorrectionClaim) => prepare(tx, "correction", claim);
export const prepareCheckoutCapability = (tx: Prisma.TransactionClient, claim: CheckoutClaim) => prepare(tx, "checkout", claim);
