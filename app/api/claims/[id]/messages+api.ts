import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import { claims, messages, posts, profiles } from "../../../../lib/db/schema";
import { rateLimit } from "../../../../lib/rate-limit";
import { assertSafeContent } from "../../../../lib/safety";

async function loadAcceptedClaimForParticipant(
  claimId: string,
  userId: string,
) {
  const db = getDb();
  const [claim] = await db
    .select()
    .from(claims)
    .where(eq(claims.id, claimId))
    .limit(1);
  if (!claim) return { error: jsonError(404, "That chat no longer exists.") };
  const [post] = await db
    .select()
    .from(posts)
    .where(eq(posts.id, claim.postId))
    .limit(1);
  if (!post) return { error: jsonError(404, "That chat no longer exists.") };
  const isParticipant =
    claim.claimantId === userId || post.authorId === userId;
  if (!isParticipant) {
    return { error: jsonError(403, "This chat is private to its two people.") };
  }
  if (claim.status !== "accepted") {
    return {
      error: jsonError(403, "Chat opens only after the claim is accepted."),
    };
  }
  const otherId = claim.claimantId === userId ? post.authorId : claim.claimantId;
  if (await isBlockedEitherWay(userId, otherId)) {
    return { error: jsonError(403, "This chat is unavailable.") };
  }
  return { claim, post };
}

/** GET /api/claims/:id/messages — chat history (participants, accepted only). */
export async function GET(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid claim id.");

    const loaded = await loadAcceptedClaimForParticipant(id, user.id);
    if ("error" in loaded) return loaded.error;

    const db = getDb();
    const rows = await db
      .select({ message: messages, senderAlias: profiles.alias })
      .from(messages)
      .innerJoin(profiles, eq(profiles.userId, messages.senderId))
      .where(eq(messages.claimId, id))
      .orderBy(asc(messages.createdAt))
      .limit(500);

    return Response.json({
      messages: rows.map((r) => ({
        id: r.message.id,
        body: r.message.body,
        createdAt: r.message.createdAt.toISOString(),
        senderAlias: r.senderAlias,
        isMine: r.message.senderId === user.id,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const messageSchema = z.object({
  body: z.string().trim().min(1).max(1000),
});

/** POST /api/claims/:id/messages — send a chat message (safety-filtered). */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid claim id.");

    if (!await rateLimit(`msg:${user.id}`, 30, 60 * 1000)) {
      return jsonError(429, "You're sending messages too fast.");
    }

    const body = messageSchema.parse(await request.json());
    assertSafeContent(body.body, "Message");

    const loaded = await loadAcceptedClaimForParticipant(id, user.id);
    if ("error" in loaded) return loaded.error;

    const db = getDb();
    const [message] = await db
      .insert(messages)
      .values({
        claimId: id,
        postId: loaded.claim.postId,
        senderId: user.id,
        body: body.body,
      })
      .returning();

    return Response.json({ message }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
