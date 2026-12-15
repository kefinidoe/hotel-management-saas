import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import HousekeepingClient from "@/components/housekeeping/HousekeepingClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";
import { loadHousekeepingSnapshot } from "@/lib/housekeeping-snapshot";
import { roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";

export const dynamic = "force-dynamic";

export default async function HousekeepingPage() {
  const tenant = await requirePageRole(ROLE_GROUPS.HOUSEKEEPING, "HOUSEKEEPING");
  try {
    const { tasks, staff } = await loadHousekeepingSnapshot(tenant.hotelId);
    return <DurableMutationProvider hotelId={tenant.hotelId} actorId={tenant.userId}><HousekeepingClient initialTasks={tasks} staff={staff} /></DurableMutationProvider>;
  } catch (error) {
    if (roomTransactionTimedOut(error)) {
      console.error("Housekeeping page snapshot transaction expired:", error);
      return <div role="alert">Housekeeping board is temporarily unavailable because the database read took too long. Refresh to try again; if this continues, check the database connection.</div>;
    }
    throw error;
  }
}
