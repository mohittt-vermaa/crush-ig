import { and, desc, eq, inArray } from "drizzle-orm";
import {
  blockedPeerIds,
  handleRouteError,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import { follows, profiles } from "../../../../lib/db/schema";

/**
 * GET /api/profiles/:alias/connections?type=followers|following
 *
 * The people behind the profile counts: `followers` = profiles that
 * follow the target, `following` = profiles the target follows.
 * Up to 200, newest first. Each row carries `isFollowing` (whether
 * the VIEWER follows that person) and `isMe`, so the list screen can
 * render Follow/Unfollow buttons without extra calls. Blocked peers
 * are filtered out, consistent with every other list in the app.
 * Aliases only — user ids never leave the server.
 */
export async function GET(request: Request, { alias }: { alias: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    const type = new URL(request.url).searchParams.get("type") ?? "followers";
    if (type !== "followers" && type !== "following") {
      return jsonError(400, "type must be 'followers' or 'following'.");
    }

    const db = getDb();
    const [target] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.alias, decodeURIComponent(alias)))
      .limit(1);
    if (!target) return jsonError(404, "That alias doesn't exist.");

    // followers: rows where the target is the followee, person = follower.
    // following: rows where the target is the follower, person = followee.
    const personId =
      type === "followers" ? follows.followerId : follows.followeeId;
    const rows = await db
      .select({ profile: profiles })
      .from(follows)
      .innerJoin(profiles, eq(profiles.userId, personId))
      .where(
        eq(
          type === "followers" ? follows.followeeId : follows.followerId,
          target.userId,
        ),
      )
      .orderBy(desc(follows.createdAt))
      .limit(200);

    // Which of these people do I follow? One lookup for the whole list.
    const personIds = rows.map((r) => r.profile.userId);
    const myFollowing = new Set<string>();
    if (personIds.length > 0) {
      const mine = await db
        .select({ followeeId: follows.followeeId })
        .from(follows)
        .where(
          and(
            eq(follows.followerId, user.id),
            inArray(follows.followeeId, personIds),
          ),
        );
      for (const row of mine) myFollowing.add(row.followeeId);
    }

    const blocked = new Set(await blockedPeerIds(user.id));
    const list = rows
      .filter((r) => !blocked.has(r.profile.userId))
      .map((r) => ({
        alias: r.profile.alias,
        avatarUrl: r.profile.avatarUrl ?? null,
        bio: r.profile.bio ?? null,
        isFollowing: myFollowing.has(r.profile.userId),
        isMe: r.profile.userId === user.id,
      }));

    return Response.json({ alias: target.alias, type, profiles: list });
  } catch (err) {
    return handleRouteError(err);
  }
}
