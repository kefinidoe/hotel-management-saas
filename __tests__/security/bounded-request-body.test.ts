import { afterEach, describe, expect, it, vi } from "vitest";
import { readBoundedText, RequestBodyTooLarge } from "@/lib/bounded-request-body";
import { readMutationBody, INVALID_JSON } from "@/lib/staff-settings-validation";
import { POST as register } from "@/app/api/auth/register/route";

function streamed(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/auth/register", {
    method: "POST",
    headers,
    // Node fetch requires duplex for a streaming request body.
    duplex: "half",
    body: new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(chunk); controller.close(); } }),
  } as RequestInit);
}
const encode = (s: string) => new TextEncoder().encode(s);

describe("bounded request bodies", () => {
  it("counts streaming bytes, including split multi-byte UTF-8", async () => {
    const bytes = encode("😀x");
    expect(await readBoundedText(streamed([bytes.slice(0, 2), bytes.slice(2)]), 5)).toBe("😀x");
    await expect(readBoundedText(streamed([bytes.slice(0, 2), bytes.slice(2)]), 4)).rejects.toBeInstanceOf(RequestBodyTooLarge);
  });
  it("rejects invalid UTF-8 and oversized settings bodies", async () => {
    await expect(readBoundedText(streamed([new Uint8Array([255])]), 10)).rejects.toThrow();
    expect(await readMutationBody(streamed([encode("x".repeat(65537))]))).toBe(INVALID_JSON);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it("rejects oversized registration streams without relying on content length", async () => {
    vi.stubEnv("ALLOW_PUBLIC_REGISTRATION", "true");
    vi.stubEnv("NEXTAUTH_URL", "http://localhost");
    const response = await register(streamed([encode("{"), encode("a".repeat(16384)), encode("}")], { origin: "http://localhost" }));
    expect(response.status).toBe(413);
  });
});
