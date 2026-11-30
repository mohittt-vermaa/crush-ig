import { and, desc, eq, notInArray } from "drizzle-orm";
import {
  blockedPeerIds,
  handleRouteError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { bookmarks, posts, profiles } from "../../lib/db/schema";
import { toFeedItems } from "../../lib/post-view";

/** GET /api/saved — confessions I bookmarked, most recently saved first. */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();
    const blocked = await blockedPeerIds(user.id);

    const conditions = [eq(bookmarks.userId, user.id)];
    if (blocked.length) conditions.push(notInArray(posts.authorId, blocked));

    const rows = await db
      .select({
        post: posts,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
      })
      .from(bookmarks)
      .innerJoin(posts, eq(posts.id, bookmarks.postId))
      .innerJoin(profiles, eq(profiles.userId, posts.authorId))
      .where(and(...conditions))
      .orderBy(desc(bookmarks.createdAt))
      .limit(100);

    return Response.json({ posts: await toFeedItems(db, user.id, rows) });
  } catch (err) {
    return handleRouteError(err);
  }
}
