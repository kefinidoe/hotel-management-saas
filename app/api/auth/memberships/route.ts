import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";

export async function GET() {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Hotel memberships are unavailable while the database is not configured." },
      { status: 503 }
    );
  }

  // Avoid evaluating the database-backed auth and Prisma modules in offline preview.
  const { authOptions } = await import("@/lib/auth");
  const { prisma } = await import("@/lib/prisma");
  const { listPendingInvitations } = await import("@/lib/invitations");
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "UNAUTHENTICATED" }, { status: 401 });
  }

  try {
    // A workspace must not disappear or appear twice when an invitation is
    // resolved between the active-membership and pending-invitation reads.
    const { memberships, pendingInvitations, platformRole } = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: session.user.id }, select: { isActive: true, platformRole: true } });
      if (!user?.isActive) throw new Error("ACCOUNT_INACTIVE");
      const memberships = await tx.hotelMembership.findMany({
        where: {
          userId: session.user.id,
          status: "ACTIVE",
          hotel: { status: { in: ["ACTIVE", "TRIALING"] } },
        },
        include: { hotel: { select: { id: true, name: true, slug: true, status: true } } },
        orderBy: { hotel: { name: "asc" } },
      });
      const pendingInvitations = await listPendingInvitations(session.user.id, tx);
      return { memberships, pendingInvitations, platformRole: user.platformRole };
    }, { isolationLevel: "RepeatableRead", timeout: 30_000 });

    return NextResponse.json({
      actorId: session.user.id,
      platformRole,
      memberships: memberships.map((m) => ({
        id: m.id,
        hotelId: m.hotelId,
        hotelName: m.hotel.name,
        hotelSlug: m.hotel.slug,
        role: m.role,
        status: m.status,
      })),
      pendingInvitations,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNT_INACTIVE") return NextResponse.json({ error: "ACCOUNT_INACTIVE" }, { status: 403 });
    console.error("Could not read membership snapshot:", error);
    return NextResponse.json({ error: "Could not retrieve memberships and invitations." }, { status: 500 });
  }
}
