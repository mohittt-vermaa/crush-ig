import { and, eq } from "drizzle-orm";
import {
  handleRouteError,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import { follows, profiles } from "../../../../lib/db/schema";
import { followStats } from "../../../../lib/post-view";
import { rateLimit } from "../../../../lib/rate-limit";

/**
 * POST /api/profiles/:alias/follow — toggle following an alias.
 * Aliases are the only public identity; the follow is stored by user id
 * server-side and only the alias + counts are ever returned.
 */
export async function POST(request: Request, { alias }: { alias: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!await rateLimit(`follow:${user.id}`, 120, 60 * 1000)) {
      return jsonError(429, "Too many taps — slow down a moment.");
    }

    const db = getDb();
    const [target] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.alias, decodeURIComponent(alias)))
      .limit(1);
    if (!target) return jsonError(404, "That alias doesn't exist.");
    if (target.userId === user.id) {
      return jsonError(400, "You can't follow yourself.");
    }
    if (await isBlockedEitherWay(user.id, target.userId)) {
      return jsonError(404, "That alias doesn't exist.");
    }

    const [existing] = await db
      .select()
      .from(follows)
      .where(
        and(
          eq(follows.followerId, user.id),
          eq(follows.followeeId, target.userId),
        ),
      )
      .limit(1);

    let following: boolean;
    if (existing) {
      await db.delete(follows).where(eq(follows.id, existing.id));
      following = false;
    } else {
      await db
        .insert(follows)
        .values({ followerId: user.id, followeeId: target.userId })
        .onConflictDoNothing();
      following = true;
    }

    const { followerCount } = await followStats(db, user.id, target.userId);
    return Response.json({ following, followerCount });
  } catch (err) {
    return handleRouteError(err);
  }
}
