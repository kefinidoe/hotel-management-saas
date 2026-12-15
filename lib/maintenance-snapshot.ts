import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/** A single tenant-scoped snapshot for both the board and the API. */
export async function loadMaintenanceSnapshot(hotelId: string) {
  return prisma.$transaction(async tx => {
    const tickets = await tx.maintenanceTicket.findMany({ where: { hotelId }, orderBy: { updatedAt: "desc" } });
    const rooms = await tx.room.findMany({ where: { hotelId }, select: { id: true, number: true, isActive: true }, orderBy: { number: "asc" } });
    const members = await tx.hotelMembership.findMany({ where: { hotelId, status: "ACTIVE", user: { isActive: true } }, select: { userId: true, role: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } });
    const roomMap = new Map(rooms.map(room => [room.id, room]));
    const memberMap = new Map(members.map(member => [member.userId, member.user.name]));
    return {
      tickets: tickets.map(ticket => {
        const room = ticket.roomId ? roomMap.get(ticket.roomId) : null;
        return { id: ticket.id, title: ticket.title, description: ticket.description, priority: ticket.priority, status: ticket.status,
          cost: ticket.cost === null ? null : Number(ticket.cost), roomId: room?.id ?? null,
          roomLinkInvalid: Boolean(ticket.roomId && !room), roomNumber: room?.number ?? null,
          assigneeId: ticket.assigneeId && memberMap.has(ticket.assigneeId) ? ticket.assigneeId : null,
          assigneeUnavailable: Boolean(ticket.assigneeId && !memberMap.has(ticket.assigneeId)),
          assigneeName: ticket.assigneeId ? memberMap.get(ticket.assigneeId) ?? null : null,
          updatedAt: ticket.updatedAt.toISOString() };
      }),
      rooms: rooms.filter(room => room.isActive).map(room => ({ id: room.id, number: room.number })),
      staff: members.map(member => ({ id: member.userId, name: member.user.name, role: member.role })),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
}
