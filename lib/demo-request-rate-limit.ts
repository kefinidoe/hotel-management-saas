const DEMO_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const DEMO_RATE_LIMIT_MAX = 5;
const rateBuckets = new Map<string, number[]>();

export function isDemoRequestRateLimited(key: string, now = Date.now()): boolean {
  const cutoff = now - DEMO_RATE_LIMIT_WINDOW_MS;
  const recent = (rateBuckets.get(key) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= DEMO_RATE_LIMIT_MAX) {
    rateBuckets.set(key, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  if (rateBuckets.size > 1000) {
    for (const [entryKey, timestamps] of rateBuckets) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        rateBuckets.delete(entryKey);
      }
    }
  }
  return false;
}

export function resetDemoRequestRateLimitForTests(): void {
  rateBuckets.clear();
}
