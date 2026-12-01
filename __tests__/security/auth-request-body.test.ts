import { describe, expect, it } from "vitest";
import { readCredentialEmail } from "@/lib/auth-request-body";
import { RequestBodyTooLarge } from "@/lib/bounded-request-body";

const request = (body: string, contentType: string) => new Request("http://localhost/api/auth/callback/credentials", { method: "POST", headers: { "content-type": contentType }, body });

describe("bounded credential inspection", () => {
  it("extracts JSON and form email while preserving the original body", async () => {
    const json = request('{"email":"one@example.test","password":"secret"}', "application/json");
    expect(await readCredentialEmail(json)).toBe("one@example.test");
    expect((await json.json()).password).toBe("secret");
    const form = request("email=two%40example.test&password=secret", "application/x-www-form-urlencoded");
    expect(await readCredentialEmail(form)).toBe("two@example.test");
    expect((await form.formData()).get("password")).toBe("secret");
  });
  it("rejects ambiguous forms and overlarge input", async () => {
    await expect(readCredentialEmail(request("email=a&email=b", "application/x-www-form-urlencoded"))).rejects.toThrow();
    await expect(readCredentialEmail(request(`email=${"x".repeat(16384)}`, "application/x-www-form-urlencoded"))).rejects.toBeInstanceOf(RequestBodyTooLarge);
  });
  it("supports ordinary multipart forms", async () => {
    const form = new FormData(); form.append("email", "three@example.test"); form.append("password", "secret");
    const req = new Request("http://localhost", { method: "POST", body: form });
    expect(await readCredentialEmail(req)).toBe("three@example.test");
  });
});
