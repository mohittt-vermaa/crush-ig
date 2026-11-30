import { and, desc, eq, ilike, notInArray, or, sql } from "drizzle-orm";
import {
  blockedPeerIds,
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import {
  claims,
  POST_CATEGORIES,
  postHearts,
  posts,
  profiles,
} from "../../lib/db/schema";
import { followStats, toFeedItems } from "../../lib/post-view";

/**
 * GET /api/explore — discover confessions, most-hearted first, then newest.
 * Optional ?q= filters over the label/context text AND matches author
 * aliases (returned in `aliases` with follow state). Optional ?category=
 * narrows the grid. Aliases only — never real identities.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    const params = new URL(request.url).searchParams;
    const q = params.get("q")?.trim() ?? "";
    if (q.length > 100) {
      return jsonError(400, "Search is limited to 100 characters.");
    }
    const category = params.get("category");
    const sort = params.get("sort");
    const blocked = await blockedPeerIds(user.id);
    const db = getDb();

    const conditions = [eq(posts.status, "open")];
    if (blocked.length) conditions.push(notInArray(posts.authorId, blocked));
    if (
      category &&
      (POST_CATEGORIES as readonly string[]).includes(category)
    ) {
      conditions.push(
        eq(posts.category, category as (typeof POST_CATEGORIES)[number]),
      );
    }
    let pattern = "";
    if (q) {
      pattern = `%${q.replace(/[%_\\]/g, "")}%`;
      const match = or(
        ilike(posts.targetLabel, pattern),
        ilike(posts.context, pattern),
        ilike(profiles.alias, pattern),
      );
      if (match) conditions.push(match);
    }

    // Trending: engagement in the last 7 days — hearts + claims (claims
    // weigh double: claiming takes more intent than tapping a heart),
    // newest first inside equal scores. Default sort stays most-hearted.
    const sevenDaysAgo = sql`now() - interval '7 days'`;
    const rows =
      sort === "trending"
        ? await db
            .select({
              post: posts,
              authorAlias: profiles.alias,
              authorAvatarUrl: profiles.avatarUrl,
              heartCount: sql<number>`count(distinct ${postHearts.id})::int`,
            })
            .from(posts)
            .innerJoin(profiles, eq(profiles.userId, posts.authorId))
            .leftJoin(postHearts, eq(postHearts.postId, posts.id))
            .leftJoin(claims, eq(claims.postId, posts.id))
            .where(and(...conditions))
            .groupBy(posts.id, profiles.alias, profiles.avatarUrl)
            .orderBy(
              sql`(
                count(distinct case when ${postHearts.createdAt} > ${sevenDaysAgo} then ${postHearts.id} end)
                + 2 * count(distinct case when ${claims.createdAt} > ${sevenDaysAgo} then ${claims.id} end)
              ) desc`,
              desc(posts.createdAt),
            )
            .limit(60)
        : await db
            .select({
              post: posts,
              authorAlias: profiles.alias,
              authorAvatarUrl: profiles.avatarUrl,
              heartCount: sql<number>`count(${postHearts.id})::int`,
            })
            .from(posts)
            .innerJoin(profiles, eq(profiles.userId, posts.authorId))
            .leftJoin(postHearts, eq(postHearts.postId, posts.id))
            .where(and(...conditions))
            .groupBy(posts.id, profiles.alias, profiles.avatarUrl)
            .orderBy(sql`count(${postHearts.id}) desc`, desc(posts.createdAt))
            .limit(60);

    // Alias matches (only when searching): alias + public counts + whether
    // the viewer already follows them. The viewer and blocked peers are
    // excluded.
    let aliases: {
      alias: string;
      avatarUrl: string | null;
      bio: string | null;
      followerCount: number;
      followedByMe: boolean;
      postCount: number;
    }[] = [];
    if (q) {
      const aliasConditions = [ilike(profiles.alias, pattern)];
      const matched = await db
        .select()
        .from(profiles)
        .where(and(...aliasConditions))
        .limit(25);
      const candidates = matched.filter(
        (p) => p.userId !== user.id && !blocked.includes(p.userId),
      );
      aliases = await Promise.all(
        candidates.slice(0, 10).map(async (p) => {
          const stats = await followStats(db, user.id, p.userId);
          const [postCountRow] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(posts)
            .where(eq(posts.authorId, p.userId));
          return {
            alias: p.alias,
            avatarUrl: p.avatarUrl ?? null,
            bio: p.bio ?? null,
            followerCount: stats.followerCount,
            followedByMe: stats.followedByMe,
            postCount: postCountRow?.count ?? 0,
          };
        }),
      );
    }

    return Response.json({
      posts: await toFeedItems(
        db,
        user.id,
        rows.map((r) => ({
          post: r.post,
          authorAlias: r.authorAlias,
          authorAvatarUrl: r.authorAvatarUrl,
        })),
      ),
      aliases,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
