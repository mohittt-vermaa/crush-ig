import { sql } from "drizzle-orm";
import { getDb } from "./db";

/**
 * Postgres-backed fixed-window rate limiter for API routes.
 *
 * One row per key in `rate_limits`; each call atomically increments the
 * counter for the current window (INSERT ... ON CONFLICT), resetting it
 * when the window has expired. Shared across server instances — the old
 * in-memory Map reset on restart and could be evaded across serverless
 * instances. Limits and window sizes are unchanged from the Map version.
 *
 * Returns true when the call is allowed (count within the limit).
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const db = getDb();
  const result = await db.execute(sql`
    INSERT INTO rate_limits (key, count, window_start)
    VALUES (${key}, 1, now())
    ON CONFLICT (key) DO UPDATE SET
      count = CASE
        WHEN rate_limits.window_start <= now() - (${windowMs} * interval '1 millisecond')
        THEN 1
        ELSE rate_limits.count + 1
      END,
      window_start = CASE
        WHEN rate_limits.window_start <= now() - (${windowMs} * interval '1 millisecond')
        THEN now()
        ELSE rate_limits.window_start
      END
    RETURNING count
  `);
  const row = result.rows[0] as { count: number } | undefined;
  return (row?.count ?? 1) <= limit;
}
