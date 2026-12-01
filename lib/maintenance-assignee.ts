import { findActiveHotelStaff } from "@/lib/hotel-staff";

/** Never disclose a global assignee ID unless it is an active member of this hotel.
 * Preserve the underlying ticket: an unavailable assignee is not an instruction
 * to erase its historical assignment. Run inside the caller's transaction. */
export async function maskMaintenanceAssignee<T extends { assigneeId?: string | null }>(ticket: T, hotelId: string, tx: unknown): Promise<T & { assigneeUnavailable: boolean }> {
  const unavailable = !!ticket.assigneeId && !(await findActiveHotelStaff(hotelId, ticket.assigneeId, tx));
  return { ...ticket, assigneeId: unavailable ? null : ticket.assigneeId, assigneeUnavailable: unavailable };
}
