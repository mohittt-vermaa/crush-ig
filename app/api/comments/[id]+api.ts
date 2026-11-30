import { eq } from "drizzle-orm";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import { comments, posts } from "../../../lib/db/schema";

/**
 * DELETE /api/comments/:id — the comment's author can delete their own
 * comment, and the post's author can delete any comment on their post
 * (author moderation). Everyone else gets a 403.
 */
export async function DELETE(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid comment id.");
    const db = getDb();

    const [comment] = await db
      .select()
      .from(comments)
      .where(eq(comments.id, id))
      .limit(1);
    if (!comment) return jsonError(404, "That comment no longer exists.");

    const [post] = await db
      .select()
      .from(posts)
      .where(eq(posts.id, comment.postId))
      .limit(1);

    const isCommentAuthor = comment.authorId === user.id;
    const isPostAuthor = post?.authorId === user.id;
    if (!isCommentAuthor && !isPostAuthor) {
      return jsonError(403, "You can't delete this comment.");
    }

    await db.delete(comments).where(eq(comments.id, id));
    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
