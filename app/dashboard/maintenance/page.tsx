
import { loadMaintenanceSnapshot } from "@/lib/maintenance-snapshot";
import MaintenanceClient from "@/components/maintenance/MaintenanceClient";
import { requirePageRole } from "@/lib/page-auth";
import { ROLE_GROUPS } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export default async function MaintenancePage() {
  const tenant = await requirePageRole(ROLE_GROUPS.MAINTENANCE, "MAINTENANCE");

  const snapshot = await loadMaintenanceSnapshot(tenant.hotelId);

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
