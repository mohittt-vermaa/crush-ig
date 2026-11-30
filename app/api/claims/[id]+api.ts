import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import { claims, posts } from "../../../lib/db/schema";

const patchSchema = z.object({
  status: z.enum(["accepted", "declined"]),
});

/** PATCH /api/claims/:id — the post's author accepts or declines a claim. */
export async function PATCH(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const body = patchSchema.parse(await request.json());
    const db = getDb();

    const [claim] = await db
      .select()
      .from(claims)
      .where(eq(claims.id, id))
      .limit(1);
    if (!claim) return jsonError(404, "That claim no longer exists.");

    const [post] = await db
      .select()
      .from(posts)
      .where(eq(posts.id, claim.postId))
      .limit(1);
    if (!post) return jsonError(404, "That confession no longer exists.");
    if (post.authorId !== user.id) {
      return jsonError(403, "Only the author can respond to claims.");
    }
    if (claim.status !== "pending") {
      return jsonError(400, "This claim has already been answered.");
    }

    const [updated] = await db
      .update(claims)
      .set({ status: body.status, updatedAt: new Date() })
      .where(eq(claims.id, id))
      .returning();

    if (body.status === "accepted") {
      // An accepted claim moves the post out of the open feed.
      await db
        .update(posts)
        .set({ status: "claimed", updatedAt: new Date() })
        .where(eq(posts.id, claim.postId));
    }

    return Response.json({ claim: updated });
  } catch (err) {
    return handleRouteError(err);
  }
}
