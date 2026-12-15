import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Resolve tenant-owned scalar links separately. A malformed room/type link must
// not leak another property's information or disappear as an apparently empty board.
export async function loadHousekeepingSnapshot(hotelId: string) {
  return prisma.$transaction(async tx => {
    const [tasks, members] = await Promise.all([
      tx.housekeepingTask.findMany({ where: { hotelId }, orderBy: { updatedAt: "desc" } }),
      tx.hotelMembership.findMany({ where: { hotelId, status: "ACTIVE", user: { isActive: true } }, select: { userId: true, role: true, user: { select: { name: true } } }, orderBy: { user: { name: "asc" } } }),
    ]);
    const rooms = await tx.room.findMany({ where: { hotelId, id: { in: tasks.map(t => t.roomId) } }, select: { id: true, number: true, roomTypeId: true, isActive: true } });
    const types = await tx.roomType.findMany({ where: { hotelId, id: { in: rooms.map(r => r.roomTypeId) } }, select: { id: true, name: true } });
    const roomMap = new Map(rooms.map(r => [r.id, r]));
    const typeMap = new Map(types.map(t => [t.id, t.name]));
    const staffMap = new Map(members.map(m => [m.userId, m.user.name]));
    return {
      tasks: tasks.map(task => {
        const room = roomMap.get(task.roomId);
        const validRoom = Boolean(room?.isActive);
        const validType = room ? typeMap.has(room.roomTypeId) : false;
        return { id: task.id, status: task.status, priority: task.priority,
          roomId: validRoom ? room!.id : null, roomNumber: validRoom ? room!.number : "Room unavailable",
          roomTypeName: validRoom ? typeMap.get(room!.roomTypeId) ?? "Room type unavailable" : "Room link unavailable",
          roomLinkInvalid: !validRoom, roomTypeUnavailable: validRoom && !validType,
          assigneeId: task.assigneeId && staffMap.has(task.assigneeId) ? task.assigneeId : null,
          assigneeName: task.assigneeId ? staffMap.get(task.assigneeId) ?? null : null,
          assigneeUnavailable: Boolean(task.assigneeId && !staffMap.has(task.assigneeId)), updatedAt: task.updatedAt.toISOString() };
      }),
      staff: members.map(m => ({ id: m.userId, name: m.user.name, role: m.role })),
    };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 30_000 });
}
