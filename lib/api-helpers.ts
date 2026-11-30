import { and, eq, inArray, or } from "drizzle-orm";
import { ZodError } from "zod";
import { getSessionUser } from "./auth";
import { getDb } from "./db";
import { blocks } from "./db/schema";
import { ensureProfile } from "./profile";
import { SafetyError } from "./safety";

export function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a route-param id is a well-formed UUID. Dynamic [id] routes
 * check this before querying: a malformed id used to reach Postgres and
 * come back as a 500 (invalid uuid syntax) instead of a clean 400.
 */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * Session-scope an API request: 401 unless signed in. Returns user+profile.
 *
 * Ban enforcement (Phase 5B) lives here because every authenticated API
 * route passes through this helper: a banned (suspended) profile gets a
 * 403 from everything. The single exception is GET /api/my, which passes
 * { allowBanned: true } so a suspended user can still see their account
 * state (and sign out — sign-out goes through Better Auth, not here).
 */
export async function requireUser(
  request: Request,
  opts?: { allowBanned?: boolean },
) {
  const user = await getSessionUser(request);
  if (!user) return { error: jsonError(401, "Sign in required.") } as const;
  const profile = await ensureProfile(user.id);
  if (profile.banned && !opts?.allowBanned) {
    return {
      error: jsonError(403, "This account has been suspended."),
    } as const;
  }
  return { user, profile } as const;
}

/** Ids this user has blocked, and ids that have blocked this user. */
export async function blockedPeerIds(userId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(blocks)
    .where(or(eq(blocks.blockerId, userId), eq(blocks.blockedId, userId)));
  const ids = new Set<string>();
  for (const row of rows) {
    ids.add(row.blockerId === userId ? row.blockedId : row.blockerId);
  }
  return [...ids];
}

export async function isBlockedEitherWay(
  a: string,
  b: string,
): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .select()
    .from(blocks)
    .where(
      or(
        and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)),
        and(eq(blocks.blockerId, b), eq(blocks.blockedId, a)),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * Best-effort client IP for rate limiting (re-audit 1.6). On Vercel,
 * `x-real-ip` is set by the platform edge and cannot be spoofed by the
 * client, so it wins; the first `x-forwarded-for` entry is only a
 * fallback for non-Vercel runtimes (local dev), where the header chain
 * starts with the original client.
 */
export function clientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  return forwarded || "unknown";
}

/** Map thrown errors from route handlers to JSON responses. */
export function handleRouteError(err: unknown): Response {
  if (err instanceof SafetyError) return jsonError(400, err.message);
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return jsonError(
      400,
      first ? `${first.path.join(".") || "body"}: ${first.message}` : "Invalid input.",
    );
  }
  console.error(err);
  return jsonError(500, "Something went wrong. Please try again.");
}

export { inArray };
