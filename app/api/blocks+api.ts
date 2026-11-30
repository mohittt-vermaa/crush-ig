import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { blocks, posts, profiles } from "../../lib/db/schema";

/**
 * GET /api/blocks — accounts I have blocked (aliases only), for Settings.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();

    const rows = await db
      .select({
        id: blocks.id,
        createdAt: blocks.createdAt,
        alias: profiles.alias,
      })
      .from(blocks)
      .innerJoin(profiles, eq(profiles.userId, blocks.blockedId))
      .where(eq(blocks.blockerId, user.id))
      .orderBy(desc(blocks.createdAt));

    return Response.json({
      blocks: rows.map((r) => ({
        id: r.id,
        alias: r.alias,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const unblockSchema = z.object({
  blockId: z.string().uuid(),
});

/** DELETE /api/blocks — unblock (by block row id from GET /api/blocks). */
export async function DELETE(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const body = unblockSchema.parse(await request.json());
    const db = getDb();

    await db
      .delete(blocks)
      .where(and(eq(blocks.id, body.blockId), eq(blocks.blockerId, user.id)));

    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

const blockSchema = z.object({
  // Block the author of a post (clients never learn user ids directly,
  // so blocking is expressed via the post they authored).
  postId: z.string().uuid(),
});

/** POST /api/blocks — block a post's author: hides them everywhere for you. */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const body = blockSchema.parse(await request.json());
    const db = getDb();

    const [post] = await db
      .select()
      .from(posts)
      .where(eq(posts.id, body.postId))
      .limit(1);
    if (!post) return jsonError(404, "That confession no longer exists.");
    if (post.authorId === user.id) {
      return jsonError(400, "You can't block yourself.");
    }

    await db
      .insert(blocks)
      .values({ blockerId: user.id, blockedId: post.authorId })
      .onConflictDoNothing({
        target: [blocks.blockerId, blocks.blockedId],
      });

    return Response.json({ ok: true }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
