/** Transaction serialization conflicts must be retried only after fresh review. */
export function roomLifecycleConflict(error: unknown): boolean {
  return !!error && typeof error === "object" && "code" in error && (error.code === "P2034" || error.code === "40001");
}
