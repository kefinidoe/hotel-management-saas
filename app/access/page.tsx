import type { Metadata } from "next";
import { NO_INDEX_ROBOTS } from "@/lib/seo";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PlatformRole } from "@prisma/client";

export const dynamic = "force-dynamic";

// This chooses a starting page only. Each destination independently checks
// the current session and its own platform or hotel permissions.
export const metadata: Metadata = {
  title: "Workspace Access",
  robots: NO_INDEX_ROBOTS,
};
export default async function AccessPage() {
  let destination: string | null = null;
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      destination = "/login";
    } else {
      const user = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { isActive: true, platformRole: true },
      });
      if (!user?.isActive) {
        destination = "/login";
      } else if (user.platformRole && [PlatformRole.PLATFORM_SUPER_ADMIN, PlatformRole.PLATFORM_SUPPORT, PlatformRole.PLATFORM_BILLING].includes(user.platformRole)) {
        // Include inactive and invited memberships so we don't bypass existing
        // workspace-selection and invitation recovery paths.
        const membership = await prisma.hotelMembership.findFirst({ where: { userId: session.user.id }, select: { id: true } });
        destination = membership ? "/select-hotel" : "/platform";
      } else {
        destination = "/dashboard";
      }
    }
  } catch (error) {
    console.error("Could not determine the account's starting page", error);
  }

  if (destination) redirect(destination);
  return (
    <main className="flex min-h-screen items-center justify-center bg-bg p-4">
      <div role="alert" className="w-full max-w-md rounded-card border border-border bg-surface p-6 shadow-card">
        <h1 className="text-xl font-semibold text-text-primary">Unable to load your access</h1>
        <p className="mt-2 text-sm text-text-secondary">We couldn’t check your account’s workspaces. Please try again when your connection is available.</p>
        <a href="/access" className="btn-primary mt-5 inline-flex">Try again</a>
      </div>
    </main>
  );
}

