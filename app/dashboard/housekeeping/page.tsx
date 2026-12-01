import { DurableMutationProvider } from "@/components/recovery/DurableMutationProvider";
import HousekeepingClient from "@/components/housekeeping/HousekeepingClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";
import { loadHousekeepingSnapshot } from "@/lib/housekeeping-snapshot";

export const dynamic = "force-dynamic";

export default async function HousekeepingPage() {
  const tenant = await requirePageRole(ROLE_GROUPS.HOUSEKEEPING, "HOUSEKEEPING");
  const { tasks, staff } = await loadHousekeepingSnapshot(tenant.hotelId);
  return <DurableMutationProvider hotelId={tenant.hotelId} actorId={tenant.userId}><HousekeepingClient initialTasks={tasks} staff={staff} /></DurableMutationProvider>;
}
