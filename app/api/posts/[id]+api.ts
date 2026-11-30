import { eq } from "drizzle-orm";
import {
  handleRouteError,
  isUuid,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import { claims, posts, profiles } from "../../../lib/db/schema";
import { followStats, toFeedItems } from "../../../lib/post-view";

/** GET /api/posts/:id — detail. Author also sees the claims on their post. */
export async function GET(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");
    const db = getDb();

    const [row] = await db
      .select({
        post: posts,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
        authorBio: profiles.bio,
      })
      .from(posts)
      .innerJoin(profiles, eq(profiles.userId, posts.authorId))
      .where(eq(posts.id, id))
      .limit(1);
    if (!row) return jsonError(404, "That confession no longer exists.");
    if (
      row.post.authorId !== user.id &&
      (await isBlockedEitherWay(user.id, row.post.authorId))
    ) {
      return jsonError(404, "That confession no longer exists.");
    }

    const isAuthor = row.post.authorId === user.id;
    let claimViews: unknown[] = [];
    let myClaim: unknown = null;

    const claimRows = await db
      .select({ claim: claims, claimantAlias: profiles.alias })
      .from(claims)
      .innerJoin(profiles, eq(profiles.userId, claims.claimantId))
      .where(eq(claims.postId, id));

    if (isAuthor) {
      claimViews = claimRows.map((r) => ({
        id: r.claim.id,
        postId: r.claim.postId,
        note: r.claim.note,
        status: r.claim.status,
        createdAt: r.claim.createdAt.toISOString(),
        claimantAlias: r.claimantAlias,
        isMine: false,
      }));
    } else {
      const mine = claimRows.find((r) => r.claim.claimantId === user.id);
      if (mine) {
        myClaim = {
          id: mine.claim.id,
          postId: mine.claim.postId,
          note: mine.claim.note,
          status: mine.claim.status,
          createdAt: mine.claim.createdAt.toISOString(),
          claimantAlias: mine.claimantAlias,
          isMine: true,
        };
      }
    }

    const [feedItem] = await toFeedItems(db, user.id, [
      {
        post: row.post,
        authorAlias: row.authorAlias,
        authorAvatarUrl: row.authorAvatarUrl,
      },
    ]);
    const authorFollow = await followStats(db, user.id, row.post.authorId);

    return Response.json({
      post: {
        ...feedItem,
        authorFollowerCount: authorFollow.followerCount,
        authorFollowedByMe: authorFollow.followedByMe,
        authorBio: row.authorBio ?? null,
      },
      claims: claimViews,
      myClaim,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** DELETE /api/posts/:id — authors can delete their own post (cascades). */
export async function DELETE(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");
    const db = getDb();

    const [post] = await db
      .select()
      .from(posts)
      .where(eq(posts.id, id))
      .limit(1);
    if (!post) return jsonError(404, "That confession no longer exists.");
    if (post.authorId !== user.id) {
      return jsonError(403, "You can only delete your own confessions.");
    }
    await db.delete(posts).where(eq(posts.id, id));
    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
