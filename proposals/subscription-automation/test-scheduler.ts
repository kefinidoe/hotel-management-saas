/** Offline test harness only: adapters are supplied by tests. No database or
 * provider access is constructed here, and this is not a production worker. */
import { queueSnapshot, runOne, type DeliveryResult, type Message, type Snapshot } from "./worker";
import { resolveEvent } from "./resolve-event";
import type { ClaimedEvent, SqlClient } from "./outbox-operations";

type State = { hotelId: string; subscriptionId: string; hotelName: string; hotelStatus: string; subscriptionStatus: string; trialEndsAt: Date | null; currentPeriodEndsAt: Date | null };
export async function testSchedulerTick(input: {
  db: SqlClient;
  now: Date;
  snapshots: Snapshot[];
  readCurrent: (event: ClaimedEvent) => Promise<{ state: State | null; recipient: string | null; invoice?: { id: string; hotelId: string; subscriptionId: string; status: string; paidAt: Date | null } }>;
  deliver: (message: Message) => Promise<DeliveryResult>;
  batchLimit?: number;
}) {
  const limit = input.batchLimit ?? 100;
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isFinite(input.now.getTime())) throw new Error("Invalid scheduler inputs");
  let queued = 0;
  for (const snapshot of input.snapshots) queued += await queueSnapshot(input.db, snapshot);
  const results: string[] = [];
  for (let i = 0; i < limit; i++) {
    const result = await runOne(input.db, input.now, async event => {
      const current = await input.readCurrent(event);
      return resolveEvent(event, current.state, current.recipient, input.now, current.invoice);
    }, input.deliver);
    if (result === "idle") break;
    results.push(result);
  }
  return { queued, results };
}
