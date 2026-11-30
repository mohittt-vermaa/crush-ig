/**
 * Minimal in-memory sliding-window rate limiter for API routes.
 * Good enough for a single-instance preview/dev server; swap for a shared
 * store (e.g. the Postgres DB or Redis) before multi-instance production.
 */
const hits = new Map<string, number[]>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const windowStart = now - windowMs;
  const recent = (hits.get(key) ?? []).filter((t) => t > windowStart);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}
