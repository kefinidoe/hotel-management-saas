// Request bodies can be streamed without a trustworthy Content-Length. Bound
// bytes as they arrive, before JSON parsing or field validation allocates more.
export class RequestBodyTooLarge extends Error {}

export async function readBoundedText(request: Request, maximumBytes: number): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumBytes) {
        // Do not wait on cancellation: upstream/tee streams may wait for a
        // second consumer, which would turn a rejection into a hanging request.
        void reader.cancel().catch(() => {});
        throw new RequestBodyTooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}
