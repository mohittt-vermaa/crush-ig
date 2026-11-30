import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { getDb } from "../../../../lib/db";
import { inboxConfessions, inboxReplies } from "../../../../lib/db/schema";
import { rateLimit } from "../../../../lib/rate-limit";
import { assertSafeContent } from "../../../../lib/safety";

/**
 * GET  /api/inbox/:id/reply — the full thread for a confession I received.
 * POST /api/inbox/:id/reply — reply as the owner (recipient).
 * Owner-only: a confession that isn't yours reads as 404.
 */

async function ownConfession(userId: string, id: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(inboxConfessions)
    .where(eq(inboxConfessions.id, id))
    .limit(1);
  if (!row || row.recipientId !== userId) return null;
  return row;
}

export async function GET(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");

    const confession = await ownConfession(user.id, id);
    if (!confession) return jsonError(404, "That confession no longer exists.");

    const db = getDb();
    const replies = await db
      .select()
      .from(inboxReplies)
      .where(eq(inboxReplies.confessionId, id))
      .orderBy(asc(inboxReplies.createdAt));

    return Response.json({
      confession: {
        id: confession.id,
        body: confession.body,
        reaction: confession.reaction ?? null,
        isRead: confession.isRead,
        isFavorite: confession.isFavorite,
        createdAt: confession.createdAt.toISOString(),
        senderKnown: confession.senderUserId !== null,
      },
      replies: replies.map((r) => ({
        id: r.id,
        authorRole: r.authorRole,
        body: r.body,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const replySchema = z.object({
  body: z.string().trim().min(1).max(500),
});

export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid confession id.");

    if (!await rateLimit(`inbox-reply:${user.id}`, 60, 60 * 60 * 1000)) {
      return jsonError(429, "Too many replies — try again in a bit.");
    }

    const confession = await ownConfession(user.id, id);
    if (!confession) return jsonError(404, "That confession no longer exists.");

    const input = replySchema.parse(await request.json());
    assertSafeContent(input.body, "Your reply");

    const db = getDb();
    const [reply] = await db
      .insert(inboxReplies)
      .values({ confessionId: id, authorRole: "owner", body: input.body })
      .returning();

    return Response.json({
      ok: true,
      reply: {
        id: reply.id,
        authorRole: reply.authorRole,
        body: reply.body,
        createdAt: reply.createdAt.toISOString(),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
