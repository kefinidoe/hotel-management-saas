import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { InvalidInventoryReplayEvidenceError } from "@/lib/inventory-replay-evidence";
import { roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";

// Stable for JSON payloads, including nested objects with different key order.
function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  return value;
}

export function mutationFingerprint(actorId: string, payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonical({ actorId, payload }))).digest("hex");
}

type Result = { status: number; body: unknown };

// Throw inside the transaction so the conditional update is rolled back before
// returning a recoverable conflict. Never persist a successful replay record.
export class InvalidStockBalanceError extends Error {}


/** Store successful responses in the same transaction as the inventory effects.
 * Advisory locking serializes same-key requests before reading the durable row;
 * the unique constraint is an additional database-level backstop. */
export async function inventoryRequest(
  req: Request, hotelId: string, actorId: string, operation: string, payload: unknown,
  perform: (tx: Prisma.TransactionClient) => Promise<Result>,
  options?: { fingerprintVersion: string; expectedStatus: number; validateReplay: (tx: Prisma.TransactionClient, response: unknown) => Promise<void>; isolationLevel?: Prisma.TransactionIsolationLevel },
): Promise<NextResponse> {
  const expectedHotel = req.headers.get("x-expected-hotel-id");
  const expectedActor = req.headers.get("x-expected-actor-id");
  if ((expectedHotel && expectedHotel !== hotelId) || (expectedActor && expectedActor !== actorId)) {
    return NextResponse.json({ error: "The active hotel or user changed; recover this request in its original context.", code: "TENANT_CONTEXT_MISMATCH" }, { status: 409 });
  }
  const key = (req.headers.get("idempotency-key") || req.headers.get("x-idempotency-key") || "").trim();
  if (key.length < 4 || key.length > 128) return NextResponse.json({ error: "An idempotency key of 4–128 characters is required." }, { status: 400 });
  const legacyFingerprint = mutationFingerprint(actorId, payload);
  const fingerprint = options ? `${options.fingerprintVersion}:${legacyFingerprint}` : legacyFingerprint;
  let outcome: Result;
  try {
    outcome = await prisma.$transaction(async (tx) => {
    const lockKey = JSON.stringify([hotelId, operation, key]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
    const where = { hotelId_operation_requestKey: { hotelId, operation, requestKey: key } };
    const previous = await tx.inventoryRequest.findUnique({ where });
    if (previous) {
      if (previous.fingerprint !== fingerprint && (!options || previous.fingerprint !== legacyFingerprint)) return { status: 409, body: { error: "Idempotency key was already used for a different request." } };
      if (options && previous.fingerprint === fingerprint) {
        if (previous.statusCode !== options.expectedStatus) throw new Error("Saved mutation result is inconsistent.");
        await options.validateReplay(tx, previous.response);
      }
      return { status: previous.statusCode, body: previous.response };
    }
    const result = await perform(tx);
    if (result.status >= 200 && result.status < 300) {
      // Prisma JSON input must not contain Decimal, Date or undefined instances.
      const response = JSON.parse(JSON.stringify(result.body)) as Prisma.InputJsonValue;
      await tx.inventoryRequest.create({ data: { hotelId, operation, requestKey: key, fingerprint, response, statusCode: result.status } });
      return { status: result.status, body: response };
    }
    return result;
    }, { ...(options?.isolationLevel ? { isolationLevel: options.isolationLevel } : {}), maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (error instanceof InvalidInventoryReplayEvidenceError) return NextResponse.json({ error: "Saved inventory result does not match its record. Investigate before retrying.", code: "INVENTORY_REPLAY_INCONSISTENT" }, { status: 409, headers: { "Cache-Control": "no-store" } });
    if (error instanceof InvalidStockBalanceError) return NextResponse.json({ error: "The stock balance is invalid. Stop stock operations and contact an administrator for investigation." }, { status: 409 });
    if (roomTransactionTimedOut(error)) return NextResponse.json({ error: "The request timed out. Refresh and verify before retrying." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    throw error;
  }
  return NextResponse.json(outcome.body, { status: outcome.status });
}
