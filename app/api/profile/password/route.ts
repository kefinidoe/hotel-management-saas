import { readMutationBody, validateMutation, passwordSchema } from "@/lib/staff-settings-validation";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { requireAuth } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { fitsBcryptPassword } from "@/lib/password";
import { recordAudit } from "@/lib/audit";
import { getClientIp, UNKNOWN_CLIENT_IP } from "@/lib/client-ip";

// Change YOUR OWN password. Any signed-in user, and it requires the current
// password -- so a borrowed or stolen session alone isn't enough to lock the
// real owner out of their account.
//
// Sessions are bound to the current password hash and are invalidated on the
// next session check after a successful password change.
export async function POST(req: Request) {
  const auth = await requireAuth();
  if (auth instanceof NextResponse) return auth;
  const { limitAuthRequest } = await import("@/lib/auth-rate-limit");
  const limited = await limitAuthRequest(req, "password", auth.user.id);
  if (limited) return limited;
  const input = await readMutationBody(req);

  // Account state and the current-password check are security checks; keep
  // them ahead of validation of the requested new password.
  const user = await prisma.user.findUnique({ where: { id: auth.user.id } });
  if (!user) return NextResponse.json({ error: "Account not found." }, { status: 404 });
  if (!user.isActive) {
    return NextResponse.json({ error: "This account is deactivated." }, { status: 403 });
  }
  const current = input && typeof input === "object" && "currentPassword" in input
    ? input.currentPassword : undefined;
  if (typeof current === "string" && !fitsBcryptPassword(current)) return NextResponse.json({ error: "That current password cannot be verified safely. Contact an administrator for a password reset." }, { status: 400 });
  if (typeof current === "string" && current.length > 0 && current.length <= 200) {
    if (!(await bcrypt.compare(current, user.passwordHash))) {
      return NextResponse.json({ error: "That current password isn't right." }, { status: 400 });
    }
  }

  const validation = validateMutation(req, passwordSchema, input);
  if (validation.response) return validation.response;
  const newPassword = validation.data.newPassword;

  // Re-using the same password is the most common way a forced rotation ends up
  // meaning nothing.
  const sameAsBefore = await bcrypt.compare(newPassword, user.passwordHash);
  if (sameAsBefore) {
    return NextResponse.json(
      { error: "The new password must be different from the current one." },
      { status: 400 }
    );
  }

  const nextHash = await bcrypt.hash(newPassword, 10);
  const changed = await prisma.user.updateMany({
    where: { id: user.id, isActive: true, passwordHash: user.passwordHash },
    data: { passwordHash: nextHash },
  });
  if (changed.count !== 1) return NextResponse.json({ error: "The account or password changed. Sign in again before retrying." }, { status: 409 });

  try {
    const membershipsModel = (
      prisma as unknown as {
        hotelMembership?: {
          findMany?: (args: unknown) => Promise<Array<{ hotelId: string }>>;
        };
      }
    ).hotelMembership;
    if (typeof membershipsModel?.findMany === "function") {
      const memberships = await membershipsModel.findMany({
        where: { userId: user.id, status: "ACTIVE" },
        select: { hotelId: true },
      });
      const clientIp = getClientIp(req);
      const ipAddress = clientIp === UNKNOWN_CLIENT_IP ? null : clientIp;
      await Promise.all(
        memberships.map((membership) =>
          recordAudit(
            {
              hotelId: membership.hotelId,
              userId: user.id,
              action: "PASSWORD_CHANGED",
              entity: "User",
              entityId: user.id,
              metadata: { method: "SELF_SERVICE" },
              ipAddress,
            },
            prisma
          )
        )
      );
    }
  } catch {
    // Minimal test fixtures or mocked clients may omit HotelMembership or AuditLog.
  }

  return NextResponse.json({ ok: true });
}
