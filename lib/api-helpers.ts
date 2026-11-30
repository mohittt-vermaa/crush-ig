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

/** Session-scope an API request: 401 unless signed in. Returns user+profile. */
export async function requireUser(request: Request) {
  const user = await getSessionUser(request);
  if (!user) return { error: jsonError(401, "Sign in required.") } as const;
  const profile = await ensureProfile(user.id);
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
