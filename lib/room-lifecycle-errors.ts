/** Transaction serialization conflicts must be retried only after fresh review. */
export function roomLifecycleConflict(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && (error.code === "P2034" || error.code === "40001");
}

/** Prisma interactive transaction expiry (P2028) or pool wait timeout (P2024). */
export function roomTransactionTimedOut(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    if ("code" in current && (current.code === "P2028" || current.code === "P2024")) {
      return true;
    }
    current = "cause" in current ? current.cause : undefined;
  }
  return false;
}
