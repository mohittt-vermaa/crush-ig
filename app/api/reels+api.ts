import { and, desc, eq, notInArray, sql } from "drizzle-orm";
import {
  blockedPeerIds,
  handleRouteError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { postHearts, posts, profiles } from "../../lib/db/schema";
import { toFeedItems } from "../../lib/post-view";

/**
 * GET /api/reels — the Reels viewer feed.
 * Real reels (kind='reel') come first, newest first; then the most-hearted
 * kind='post' confessions are appended so the viewer never runs dry.
 * Every item carries `isReel` so the client can badge/animate accordingly.
 * Aliases only — never real identities.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    const blocked = await blockedPeerIds(user.id);
    const db = getDb();

    const base = [eq(posts.status, "open")];
    if (blocked.length) base.push(notInArray(posts.authorId, blocked));

    const reelRows = await db
      .select({
        post: posts,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
      })
      .from(posts)
      .innerJoin(profiles, eq(profiles.userId, posts.authorId))
      .where(and(...base, eq(posts.kind, "reel")))
      .orderBy(desc(posts.createdAt))
      .limit(30);

    const topPostRows = await db
      .select({
        post: posts,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
      })
      .from(posts)
      .innerJoin(profiles, eq(profiles.userId, posts.authorId))
      .leftJoin(postHearts, eq(postHearts.postId, posts.id))
      .where(and(...base, eq(posts.kind, "post")))
      .groupBy(posts.id, profiles.alias, profiles.avatarUrl)
      .orderBy(sql`count(${postHearts.id}) desc`, desc(posts.createdAt))
      .limit(30);

    const items = await toFeedItems(db, user.id, [
      ...reelRows,
      ...topPostRows,
    ]);
    return Response.json({ posts: items });
  } catch (err) {
    return handleRouteError(err);
  }
}
