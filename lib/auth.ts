import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { createHmac } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { fitsBcryptPassword } from "@/lib/password";

if (process.env.NEXTAUTH_SECRET) {
  process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET
    .replace(/^NEXTAUTH_SECRET\s*=\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .trim();
}

if (process.env.NEXTAUTH_URL) {
  process.env.NEXTAUTH_URL = process.env.NEXTAUTH_URL
    .replace(/^NEXTAUTH_URL\s*=\s*/i, "")
    .replace(/^["']+|["']+$/g, "")
    .replace(/\/+$/, "")
    .trim();
}

// Bind sessions to the current password without putting the password hash in the JWT.
function credentialStamp(passwordHash: string): string | null {
  const secret = process.env.NEXTAUTH_SECRET;
  return secret ? createHmac("sha256", secret).update("credential-stamp\0").update(passwordHash).digest("hex") : null;
}

export const authOptions: NextAuthOptions = {
  // NextAuth's default cookie options are HttpOnly, SameSite=Lax and path=/.
  // Force its secure cookie names and Secure attribute for production, even if
  // a proxy presents an internal HTTP URL to the application.
  useSecureCookies: process.env.NODE_ENV === "production" ? true : undefined,
  session: { strategy: "jwt", maxAge: 12 * 60 * 60, updateAge: 60 * 60 },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password || !fitsBcryptPassword(credentials.password)) return null;
        if (!process.env.DATABASE_URL?.trim()) {
          throw new Error("DATABASE_UNAVAILABLE");
        }
        const cleanEmail = credentials.email.trim();
        const user = await prisma.user.findFirst({
          where: {
            email: { equals: cleanEmail, mode: "insensitive" },
          },
        });
        if (!user || !user.isActive) return null;
        const valid = await bcrypt.compare(credentials.password, user.passwordHash);
        if (!valid) return null;
        try {
          await prisma.user.update({
            where: { id: user.id },
            data: { lastLoginAt: new Date() },
          });
        } catch {
          // Do not block sign-in if lastLoginAt update fails on pooled connections
        }
        const stamp = credentialStamp(user.passwordHash);
        if (!stamp) throw new Error("AUTH_SECRET_UNAVAILABLE");
        return {
          credentialStamp: stamp,
          id: user.id,
          name: user.name,
          email: user.email,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.credentialStamp = (user as typeof user & { credentialStamp?: string }).credentialStamp;
      }
      return token;
    },
    async session({ session, token }) {
      if (!session.user) return session;
      if (!token.id || typeof token.credentialStamp !== "string") return null as unknown as typeof session;

      try {
        const user = await prisma.user.findUnique({
          where: { id: token.id as string },
          select: { id: true, name: true, email: true, isActive: true, passwordHash: true },
        });
        if (!user || !user.isActive || credentialStamp(user.passwordHash) !== token.credentialStamp) {
          return null as unknown as typeof session;
        }
        session.user.id = user.id;
        session.user.name = user.name;
        session.user.email = user.email;
      } catch {
        // Without the current account record, revocation and active status
        // cannot be verified. Do not turn a database outage into access.
        return null as unknown as typeof session;
      }
      return session;
    },
  },
};
