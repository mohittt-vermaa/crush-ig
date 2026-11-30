import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import { claims, posts } from "../../../lib/db/schema";

const patchSchema = z.object({
  status: z.enum(["accepted", "declined"]),
});

/**
 * PATCH /api/claims/:id — the post's author accepts or declines a claim.
 *
 * Acceptance is atomic: the whole decision runs in one transaction that
 * locks the post row first, so two concurrent accepts (of this or of a
 * sibling claim) serialize — the second one sees the post already
 * claimed / the claim already answered and fails with 409. Accepting
 * also moves the post to "claimed" and auto-declines the post's other
 * pending claims, all in the same transaction.
 */
export async function PATCH(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid claim id.");
    const body = patchSchema.parse(await request.json());
    const db = getDb();

    const outcome = await db.transaction(async (tx) => {
      const [claim] = await tx
        .select()
        .from(claims)
        .where(eq(claims.id, id))
        .limit(1);
      if (!claim) {
        return { status: 404, message: "That claim no longer exists." } as const;
      }

      // Lock the post row for the rest of the transaction: every claim
      // decision for this post queues behind this one.
      const [post] = await tx
        .select()
        .from(posts)
        .where(eq(posts.id, claim.postId))
        .limit(1)
        .for("update");
      if (!post) {
        return {
          status: 404,
          message: "That confession no longer exists.",
        } as const;
      }
      if (post.authorId !== user.id) {
        return {
          status: 403,
          message: "Only the author can respond to claims.",
        } as const;
      }
      if (claim.status !== "pending") {
        return {
          status: 409,
          message: "This claim has already been answered.",
        } as const;
      }
      if (body.status === "accepted" && post.status !== "open") {
        return {
          status: 409,
          message: "This confession has already been claimed.",
        } as const;
      }

      const [updated] = await tx
        .update(claims)
        .set({ status: body.status, updatedAt: new Date() })
        .where(and(eq(claims.id, id), eq(claims.status, "pending")))
        .returning();
      if (!updated) {
        return {
          status: 409,
          message: "This claim has already been answered.",
        } as const;
      }

      if (body.status === "accepted") {
        // An accepted claim moves the post out of the open feed, and
        // every other pending claim on it is declined.
        await tx
          .update(posts)
          .set({ status: "claimed", updatedAt: new Date() })
          .where(eq(posts.id, claim.postId));
        await tx
          .update(claims)
          .set({ status: "declined", updatedAt: new Date() })
          .where(
            and(
              eq(claims.postId, claim.postId),
              eq(claims.status, "pending"),
              ne(claims.id, id),
            ),
          );
      }

      return { status: 200, claim: updated } as const;
    });

    if (outcome.status !== 200) {
      return jsonError(outcome.status, outcome.message);
    }
    return Response.json({ claim: outcome.claim });
  } catch (err) {
    return handleRouteError(err);
  }
}
