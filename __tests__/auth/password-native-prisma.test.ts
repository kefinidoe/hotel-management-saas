import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Local handwritten tables and mocked authorization/rate limiter; no migrations.
const state = vi.hoisted(() => ({ db: null as any }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return state.db; } }));
vi.mock("@/lib/authz", () => ({ requireAuth: async () => ({ user: { id: "user" } }) }));
vi.mock("@/lib/auth-rate-limit", () => ({ limitAuthRequest: async () => null }));
const enabled = process.env.LOCAL_NATIVE_FINANCIAL_FIXTURE === "1";
const schema = `password_fixture_${randomBytes(8).toString("hex")}`;
let db: PrismaClient;
let changePassword: typeof import("@/app/api/profile/password/route").POST;
let register: typeof import("@/app/api/auth/register/route").POST;
let authOptions: typeof import("@/lib/auth").authOptions;
let gate: { count: number; read: () => void; release: Promise<void> } | null = null;

beforeAll(async () => {
  if (!enabled) return;
  const admin = new PrismaClient({ datasources: { db: { url: "postgresql://disposable@127.0.0.1:55449/postgres" } } });
  try {
    const rows = await admin.$queryRaw<Array<{ dir: string }>>`SELECT current_setting('data_directory') AS dir`;
    if (path.resolve(rows[0].dir) !== path.resolve(".cache/local-pg17/data")) throw new Error("Refusing non-fixture database");
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  } finally { await admin.$disconnect(); }
  db = new PrismaClient({ datasources: { db: { url: `postgresql://disposable@127.0.0.1:55449/postgres?schema=${schema}` } } });
  await db.$executeRawUnsafe(`CREATE TYPE "PlatformRole" AS ENUM ('PLATFORM_SUPER_ADMIN','PLATFORM_SUPPORT','PLATFORM_BILLING')`);
  await db.$executeRawUnsafe(`CREATE TABLE "User" (id text PRIMARY KEY,name text NOT NULL,email text NOT NULL UNIQUE,phone text,"passwordHash" text NOT NULL,"platformRole" "PlatformRole",department text,"isActive" boolean NOT NULL DEFAULT true,"lastLoginAt" timestamp,"createdAt" timestamp NOT NULL DEFAULT now(),"updatedAt" timestamp NOT NULL DEFAULT now())`);
  state.db = new Proxy(db, { get(target, prop) {
    if (prop !== "user") { const value = Reflect.get(target, prop, target); return typeof value === "function" ? value.bind(target) : value; }
    return new Proxy(target.user, { get(model, key) {
      const method = Reflect.get(model, key, model);
      if (key === "findUnique") return async (...args: any[]) => {
        const result = await (method as any).apply(model, args);
        const current = gate;
        if (current) { if (++current.count === 1) { current.read(); await current.release; } }
        return result;
      };
      return typeof method === "function" ? method.bind(model) : method;
    } });
  } });
  vi.stubEnv("NEXTAUTH_SECRET", "native-fixture-secret");
  vi.stubEnv("DATABASE_URL", "postgresql://fixture@127.0.0.1/fixture");
  vi.stubEnv("ALLOW_PUBLIC_REGISTRATION", "true");
  vi.stubEnv("NEXTAUTH_URL", "http://localhost");
  changePassword = (await import("@/app/api/profile/password/route")).POST;
  register = (await import("@/app/api/auth/register/route")).POST;
  authOptions = (await import("@/lib/auth")).authOptions;
}, 30000);
beforeEach(async () => {
  if (!enabled) return;
  gate = null;
  await db.$executeRawUnsafe(`TRUNCATE "User"`);
  const hash = await bcrypt.hash("original-password", 4);
  await db.$executeRaw`INSERT INTO "User" (id,name,email,"passwordHash") VALUES ('user','Staff','staff@example.test',${hash})`;
});
afterAll(async () => { if (enabled && db) { await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); await db.$disconnect(); } vi.unstubAllEnvs(); });
const change = (currentPassword: string, newPassword: string) => changePassword(new Request("http://localhost/api/profile/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ currentPassword, newPassword }) }));
const signup = (password: string) => register(new Request("http://localhost/api/auth/register", { method: "POST", headers: { origin: "http://localhost", "content-type": "application/json" }, body: JSON.stringify({ name: "New User", email: "new@example.test", password }) }));

describe.skipIf(!enabled)("password routes on native PostgreSQL handwritten fixture", () => {
  it("rejects bcrypt byte truncation on registration and password changes, including multibyte input", async () => {
    expect((await signup("a".repeat(73))).status).toBe(400);
    expect((await signup("😀".repeat(19))).status).toBe(400);
    expect((await change("original-password", "😀".repeat(19))).status).toBe(400);
    expect((await change("x".repeat(73), "other-password")).status).toBe(400);
    expect((await signup("😀".repeat(18))).status).toBe(201);
    expect((await db.user.findUnique({ where: { email: "new@example.test" } }))?.passwordHash).toBeTruthy();
  });
  it("authenticates a valid legacy hash but rejects an overlong suffix that bcrypt otherwise ignores", async () => {
    const original = "a".repeat(72);
    const hash = await bcrypt.hash(original, 4);
    await db.user.update({ where: { id: "user" }, data: { passwordHash: hash } });
    expect(await bcrypt.compare(original + "suffix", hash)).toBe(true);
    const provider = authOptions.providers[0] as any;
    const loggedIn = await provider.options.authorize({ email: "staff@example.test", password: original });
    expect(loggedIn).toMatchObject({ id: "user" });
    expect(await provider.options.authorize({ email: "staff@example.test", password: original + "suffix" })).toBeNull();
    const token = await (authOptions.callbacks!.jwt as any)({ token: {}, user: loggedIn });
    const getSession = () => (authOptions.callbacks!.session as any)({ token, session: { user: {}, expires: "later" } });
    expect(await getSession()).toMatchObject({ user: { id: "user" } });
    expect((await change(original, "replacement-password")).status).toBe(200);
    expect(await getSession()).toBeNull();
  });
  it("allows only one concurrent password change based on the same old hash", async () => {
    await import("@/lib/auth-rate-limit");
    let read!: () => void, release!: () => void;
    const seen = new Promise<void>(r => { read = r; });
    gate = { count: 0, read, release: new Promise<void>(r => { release = r; }) };
    const first = change("original-password", "first-password");
    await seen;
    let second: Response;
    try { second = await change("original-password", "second-password"); } finally { release(); gate = null; }
    const responses = [await first, second];
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    const stored = (await db.user.findUnique({ where: { id: "user" } }))!.passwordHash;
    expect(await bcrypt.compare("original-password", stored)).toBe(false);
    const matches = await Promise.all([bcrypt.compare("first-password", stored), bcrypt.compare("second-password", stored)]);
    expect(matches.filter(Boolean)).toHaveLength(1);
  }, 20000);
});
