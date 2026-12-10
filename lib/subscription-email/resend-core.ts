/**
 * Transport only. Not wired to a scheduler or subscription events.
 * Provider acceptance is not proof of inbox delivery. Durable event tracking,
 * recipient consent and recovery from uncertain outcomes belong to the caller.
 */
export type ResendResult =
  | { status: "disabled" }
  | { status: "accepted"; providerId: string }
  | { status: "rejected"; httpStatus: number }
  | { status: "unknown" };

export async function sendSubscriptionEmail(input: {
  recipient: string;
  subject: string;
  text: string;
  idempotencyKey: string;
}, config: { enabled: boolean; apiKey?: string; from?: string }, send: typeof fetch = fetch): Promise<ResendResult> {
  if (!config.enabled) return { status: "disabled" };
  if (!config.apiKey?.trim() || !config.from?.trim()) throw new Error("Subscription email sender is not configured.");
  if (!input.recipient.trim() || /[\r\n]/.test(input.recipient) || !input.subject.trim() || /[\r\n]/.test(input.subject) || !input.text.trim() || !/^[A-Za-z0-9/_-]{1,256}$/.test(input.idempotencyKey)) {
    throw new Error("Invalid subscription email request.");
  }
  let response: Response;
  try {
    response = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": input.idempotencyKey },
      body: JSON.stringify({ from: config.from, to: [input.recipient], subject: input.subject, text: input.text }),
    });
  } catch {
    return { status: "unknown" };
  }
  // A server error or idempotency conflict can follow an accepted request.
  if (response.status >= 500 || response.status === 409) return { status: "unknown" };
  if (!response.ok) return { status: "rejected", httpStatus: response.status };
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "id" in body && typeof body.id === "string" && body.id.trim()) return { status: "accepted", providerId: body.id };
  } catch { /* A successful but unreadable response is an unknown outcome. */ }
  return { status: "unknown" };
}
