import { and, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { closeFriends, follows, profiles } from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";

const aliasBody = z.object({
  alias: z.string().trim().min(1).max(48),
});

interface Candidate {
  alias: string;
  avatarUrl: string | null;
  isCloseFriend: boolean;
}

/**
 * GET /api/close-friends — my close-friends list plus the people I can
 * add: everyone who follows me or whom I follow (aliases only), each
 * flagged with whether they're already on the list.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();

    const [mine, followerRows, followeeRows] = await Promise.all([
      db
        .select({ friendId: closeFriends.friendId })
        .from(closeFriends)
        .where(eq(closeFriends.ownerId, user.id)),
      db
        .select({ id: follows.followerId })
        .from(follows)
        .where(eq(follows.followeeId, user.id)),
      db
        .select({ id: follows.followeeId })
        .from(follows)
        .where(eq(follows.followerId, user.id)),
    ]);
    const cfIds = new Set(mine.map((r) => r.friendId));
    const candidateIds = [
      ...new Set([
        ...followerRows.map((r) => r.id),
        ...followeeRows.map((r) => r.id),
      ]),
    ].filter((id) => id !== user.id);

    let candidates: Candidate[] = [];
    if (candidateIds.length) {
      const rows = await db
        .select()
        .from(profiles)
        .where(inArray(profiles.userId, candidateIds));
      candidates = rows
        .map((p) => ({
          alias: p.alias,
          avatarUrl: p.avatarUrl ?? null,
          isCloseFriend: cfIds.has(p.userId),
        }))
        .sort((a, b) => a.alias.localeCompare(b.alias));
    }

    return Response.json({
      friends: candidates.filter((c) => c.isCloseFriend),
      candidates,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

type ProfileRow = typeof profiles.$inferSelect;

/** Resolve an alias body to a profile, with the shared guard rails. */
async function resolveTarget(
  request: Request,
  aliasRaw: string,
): Promise<{ error: Response } | { userId: string; target: ProfileRow }> {
  const auth = await requireUser(request);
  if ("error" in auth) {
    return { error: auth.error ?? jsonError(401, "Sign in required.") };
  }
  const { user } = auth;
  const db = getDb();
  const [target] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.alias, aliasRaw))
    .limit(1);
  if (!target) return { error: jsonError(404, "That alias doesn't exist.") };
  if (target.userId === user.id) {
    return { error: jsonError(400, "You can't add yourself.") };
  }
  if (await isBlockedEitherWay(user.id, target.userId)) {
    return { error: jsonError(404, "That alias doesn't exist.") };
  }
  return { userId: user.id, target };
}

/**
 * PUT /api/close-friends {alias} — add someone to my close-friends
 * list. They must be one of my followers or someone I follow.
 */
export async function PUT(request: Request) {
  try {
    const body = aliasBody.parse(await request.json());
    const resolved = await resolveTarget(request, body.alias);
    if ("error" in resolved) return resolved.error;
    const { userId, target } = resolved;

    if (!(await rateLimit(`close-friend:${userId}`, 120, 60 * 1000))) {
      return jsonError(429, "Too many changes — slow down a moment.");
    }

    const db = getDb();
    const [connection] = await db
      .select({ id: follows.id })
      .from(follows)
      .where(
        or(
          and(
            eq(follows.followerId, userId),
            eq(follows.followeeId, target.userId),
          ),
          and(
            eq(follows.followerId, target.userId),
            eq(follows.followeeId, userId),
          ),
        ),
      )
      .limit(1);
    if (!connection) {
      return jsonError(
        400,
        "You can only add people who follow you or whom you follow.",
      );
    }

    await db
      .insert(closeFriends)
      .values({ ownerId: userId, friendId: target.userId })
      .onConflictDoNothing();
    return Response.json({ ok: true, alias: target.alias, isCloseFriend: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** DELETE /api/close-friends {alias} — remove someone from my list. */
export async function DELETE(request: Request) {
  try {
    const body = aliasBody.parse(await request.json());
    const resolved = await resolveTarget(request, body.alias);
    if ("error" in resolved) return resolved.error;
    const { userId, target } = resolved;
    const db = getDb();
    await db
      .delete(closeFriends)
      .where(
        and(
          eq(closeFriends.ownerId, userId),
          eq(closeFriends.friendId, target.userId),
        ),
      );
    return Response.json({ ok: true, alias: target.alias, isCloseFriend: false });
  } catch (err) {
    return handleRouteError(err);
  }
}
