import { and, eq, sql } from "drizzle-orm";
import {
  handleRouteError,
  isUuid,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import { postHearts, posts } from "../../../../lib/db/schema";
import { rateLimit } from "../../../../lib/rate-limit";

/** POST /api/posts/:id/heart — toggle my heart on a confession. */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");

    if (!await rateLimit(`heart:${user.id}`, 120, 60 * 1000)) {
      return jsonError(429, "Too many taps — slow down a moment.");
    }

    const db = getDb();
    const [post] = await db
      .select()
      .from(posts)
      .where(eq(posts.id, id))
      .limit(1);
    if (!post) return jsonError(404, "That confession no longer exists.");
    if (
      post.authorId !== user.id &&
      (await isBlockedEitherWay(user.id, post.authorId))
    ) {
      return jsonError(404, "That confession no longer exists.");
    }

    const [existing] = await db
      .select()
      .from(postHearts)
      .where(
        and(eq(postHearts.postId, id), eq(postHearts.userId, user.id)),
      )
      .limit(1);

    let active: boolean;
    if (existing) {
      await db.delete(postHearts).where(eq(postHearts.id, existing.id));
      active = false;
    } else {
      await db
        .insert(postHearts)
        .values({ postId: id, userId: user.id })
        .onConflictDoNothing();
      active = true;
    }

    const [countRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(postHearts)
      .where(eq(postHearts.postId, id));

    return Response.json({ active, count: countRow?.count ?? 0 });
  } catch (err) {
    return handleRouteError(err);
  }
}
