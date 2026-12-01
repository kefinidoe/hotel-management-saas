import NextAuth from "next-auth";
import { NextResponse, type NextRequest } from "next/server";
import { readCredentialEmail } from "@/lib/auth-request-body";
import { RequestBodyTooLarge } from "@/lib/bounded-request-body";
import { isDatabaseConfigured } from "@/lib/db-safety-guard";

type AuthRouteContext = { params: Promise<{ nextauth: string[] }> };

async function handler(req: NextRequest, context: AuthRouteContext) {
  if (!isDatabaseConfigured()) {
    return NextResponse.json(
      { error: "DATABASE_UNAVAILABLE", message: "Authentication is unavailable while the database is not configured." },
      { status: 503 }
    );
  }

  // Only the credentials callback is a login attempt; session, CSRF and signout
  // requests must not consume the login budget. Read a clone for NextAuth.
  const { nextauth } = await context.params;
  if (req.method === "POST" && nextauth.length === 2 && nextauth[0] === "callback" && nextauth[1] === "credentials") {
    let email = "";
    try {
      email = await readCredentialEmail(req);
    } catch (error) {
      if (error instanceof RequestBodyTooLarge) {
        // The clone is already cancelled by the bounded reader; cancel the
        // original too, without waiting on the tee's other branch.
        void req.body?.cancel().catch(() => {});
        return NextResponse.json({ error: "REQUEST_BODY_TOO_LARGE" }, { status: 413 });
      }
      return NextResponse.json({ error: "INVALID_REQUEST_BODY" }, { status: 400 });
    }
    const { limitAuthRequest } = await import("@/lib/auth-rate-limit");
    const limited = await limitAuthRequest(req, "login", email);
    if (limited) return limited;
  }

  // Load database-backed credentials/session callbacks only when the database is configured.
  const { authOptions } = await import("@/lib/auth");
  return NextAuth(req, context, authOptions);
}

export { handler as GET, handler as POST };
