
import { loadMaintenanceSnapshot } from "@/lib/maintenance-snapshot";
import { roomTransactionTimedOut } from "@/lib/room-lifecycle-errors";
import MaintenanceClient from "@/components/maintenance/MaintenanceClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function MaintenancePage() {
  const tenant = await requirePageRole(ROLE_GROUPS.MAINTENANCE, "MAINTENANCE");

  let snapshot: Awaited<ReturnType<typeof loadMaintenanceSnapshot>>;
  try {
    snapshot = await loadMaintenanceSnapshot(tenant.hotelId);
  } catch (error) {
    if (roomTransactionTimedOut(error)) {
      console.error("Maintenance page snapshot transaction expired:", error);
      return <div role="alert">Maintenance board is temporarily unavailable because the database read took too long. Refresh to try again; if this continues, check the database connection.</div>;
    }
    throw error;
  }

  return (
    <MaintenanceClient
      initialTickets={snapshot.tickets}
      activeTenantId={tenant.hotelId}
      activeUserId={tenant.userId}
      rooms={snapshot.rooms}
      staff={snapshot.staff}
    />
  );
}
