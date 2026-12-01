import { readBoundedText } from "@/lib/bounded-request-body";

// NextAuth still consumes the original request. Only inspect a bounded clone.
// Standard credential requests are JSON, URL-encoded forms or multipart forms.
export async function readCredentialEmail(request: Request): Promise<string> {
  const contentType = request.headers.get("content-type") || "";
  const body = await readBoundedText(request.clone(), 16 * 1024);
  if (contentType.toLowerCase().startsWith("application/json")) {
    const value = JSON.parse(body);
    return typeof value?.email === "string" ? value.email : "";
  }
  const form = await new Request("http://localhost", {
    method: "POST", headers: { "content-type": contentType }, body,
  }).formData();
  const emails = form.getAll("email");
  if (emails.length > 1) throw new Error("Duplicate email");
  return typeof emails[0] === "string" ? emails[0] : "";
}
