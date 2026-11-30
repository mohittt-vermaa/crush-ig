import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import { claims, posts, profiles } from "../../../../lib/db/schema";
import { rateLimit } from "../../../../lib/rate-limit";
import { assertSafeContent } from "../../../../lib/safety";

const claimSchema = z.object({
  note: z.string().trim().min(1).max(300),
});

/**
 * POST /api/posts/:id/claims — SELF-claim only: "I think this might be me."
 * The note may only describe the claimant themselves. Claiming your own
 * post is rejected; nobody can submit information about a third party.
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");

    if (!await rateLimit(`claim:${user.id}`, 10, 24 * 60 * 60 * 1000)) {
      return jsonError(429, "Too many claims today — try again tomorrow.");
    }

    const body = claimSchema.parse(await request.json());
    assertSafeContent(body.note, "Your note");

    const db = getDb();
    const [post] = await db
      .select()
      .from(posts)
      .where(eq(posts.id, id))
      .limit(1);
    if (!post) return jsonError(404, "That confession no longer exists.");
    if (post.authorId === user.id) {
      return jsonError(400, "You can't claim your own confession.");
    }
    if (post.status !== "open") {
      return jsonError(400, "This confession is no longer open for claims.");
    }
    if (await isBlockedEitherWay(user.id, post.authorId)) {
      return jsonError(404, "That confession no longer exists.");
    }

    const [claim] = await db
      .insert(claims)
      .values({ postId: id, claimantId: user.id, note: body.note })
      .onConflictDoNothing({
        target: [claims.postId, claims.claimantId],
      })
      .returning();
    if (!claim) {
      return jsonError(409, "You've already claimed this confession.");
    }
    return Response.json({ claim }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

/** GET /api/posts/:id/claims — only the post's author can list claims. */
export async function GET(request: Request, { id }: { id: string }) {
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
      return jsonError(403, "Only the author can see claims on this post.");
    }

    const rows = await db
      .select({ claim: claims, claimantAlias: profiles.alias })
      .from(claims)
      .innerJoin(profiles, eq(profiles.userId, claims.claimantId))
      .where(eq(claims.postId, id))
      .orderBy(desc(claims.createdAt));

    return Response.json({
      claims: rows.map((r) => ({
        id: r.claim.id,
        postId: r.claim.postId,
        note: r.claim.note,
        status: r.claim.status,
        createdAt: r.claim.createdAt.toISOString(),
        claimantAlias: r.claimantAlias,
        isMine: false,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
