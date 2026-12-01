import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const state = vi.hoisted(() => ({ next: vi.fn(), limit: vi.fn() }));
vi.mock("next-auth", () => ({ default: state.next }));
vi.mock("@/lib/auth-rate-limit", () => ({ limitAuthRequest: state.limit }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/db-safety-guard", () => ({ isDatabaseConfigured: () => true }));
import { POST } from "@/app/api/auth/[...nextauth]/route";

const context = { params: Promise.resolve({ nextauth: ["callback", "credentials"] }) };
const req = (body: string) => new NextRequest("http://localhost/api/auth/callback/credentials", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body });

beforeEach(() => { state.next.mockReset(); state.limit.mockReset(); state.limit.mockResolvedValue(null); state.next.mockResolvedValue(NextResponse.json({ ok: true })); });

describe("credential callback body guard", () => {
  it("passes a valid original request to NextAuth after rate limiting", async () => {
    const input = req("email=one%40example.test&password=secret");
    expect((await POST(input, context)).status).toBe(200);
    expect(state.limit).toHaveBeenCalledWith(input, "login", "one@example.test");
    expect((await state.next.mock.calls[0][0].formData()).get("password")).toBe("secret");
  });
  it("rejects an oversized body before rate limiting or authentication", async () => {
    expect((await POST(req(`email=${"x".repeat(16384)}`), context)).status).toBe(413);
    expect(state.limit).not.toHaveBeenCalled(); expect(state.next).not.toHaveBeenCalled();
  });
  it("rejects duplicate email fields before authentication", async () => {
    expect((await POST(req("email=a&email=b"), context)).status).toBe(400);
    expect(state.next).not.toHaveBeenCalled();
  });
});
