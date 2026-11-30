import { and, asc, eq, notInArray } from "drizzle-orm";
import { z } from "zod";
import {
  blockedPeerIds,
  handleRouteError,
  isUuid,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import { comments, posts, profiles } from "../../../../lib/db/schema";
import { rateLimit } from "../../../../lib/rate-limit";
import { assertSafeContent } from "../../../../lib/safety";

const commentSchema = z.object({
  body: z.string().trim().min(1).max(300),
});

async function loadPost(id: string) {
  const db = getDb();
  const [post] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1);
  return post;
}

/**
 * GET /api/posts/:id/comments — the public comment thread, oldest first.
 * Aliases only; comments from blocked peers are hidden.
 */
export async function GET(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");
    const db = getDb();

    const post = await loadPost(id);
    if (!post) return jsonError(404, "That confession no longer exists.");
    if (
      post.authorId !== user.id &&
      (await isBlockedEitherWay(user.id, post.authorId))
    ) {
      return jsonError(404, "That confession no longer exists.");
    }

    const blocked = await blockedPeerIds(user.id);
    const conditions = [eq(comments.postId, id)];
    if (blocked.length) {
      conditions.push(notInArray(comments.authorId, blocked));
    }

    const rows = await db
      .select({
        comment: comments,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
      })
      .from(comments)
      .innerJoin(profiles, eq(profiles.userId, comments.authorId))
      .where(and(...conditions))
      .orderBy(asc(comments.createdAt))
      .limit(200);

    return Response.json({
      viewerIsPostAuthor: post.authorId === user.id,
      comments: rows.map((r) => ({
        id: r.comment.id,
        postId: r.comment.postId,
        body: r.comment.body,
        createdAt: r.comment.createdAt.toISOString(),
        authorAlias: r.authorAlias,
        authorAvatarUrl: r.authorAvatarUrl ?? null,
        isMine: r.comment.authorId === user.id,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * POST /api/posts/:id/comments — add a comment. Safety-screened and
 * rate-limited; blocked pairs can't interact (same rule as claims).
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");

    if (!await rateLimit(`comment:${user.id}`, 30, 60 * 60 * 1000)) {
      return jsonError(429, "You're commenting too fast — try again in a bit.");
    }

    const body = commentSchema.parse(await request.json());
    assertSafeContent(body.body, "Your comment");

    const db = getDb();
    const post = await loadPost(id);
    if (!post) return jsonError(404, "That confession no longer exists.");
    if (
      post.authorId !== user.id &&
      (await isBlockedEitherWay(user.id, post.authorId))
    ) {
      return jsonError(404, "That confession no longer exists.");
    }

    const [comment] = await db
      .insert(comments)
      .values({ postId: id, authorId: user.id, body: body.body })
      .returning();

    return Response.json(
      {
        comment: {
          id: comment.id,
          postId: comment.postId,
          body: comment.body,
          createdAt: comment.createdAt.toISOString(),
          authorAlias: profile.alias,
          authorAvatarUrl: profile.avatarUrl ?? null,
          isMine: true,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
