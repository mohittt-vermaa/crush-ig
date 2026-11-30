import { desc, eq, inArray, sql } from "drizzle-orm";
import {
  blockedPeerIds,
  handleRouteError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { inboxConfessions, inboxReplies } from "../../lib/db/schema";

/**
 * GET /api/inbox — confessions sent to MY personal link, newest first.
 * Confessions from people in my block graph (either direction) are hidden.
 * The sender's identity is never returned — only `senderKnown` (whether
 * they were logged in, which the block filter needs to be meaningful).
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();
    const blocked = new Set(await blockedPeerIds(user.id));

    const rows = await db
      .select()
      .from(inboxConfessions)
      .where(eq(inboxConfessions.recipientId, user.id))
      .orderBy(desc(inboxConfessions.createdAt))
      .limit(100);

    const visible = rows.filter(
      (r) => !r.senderUserId || !blocked.has(r.senderUserId),
    );

    const replyCounts = new Map<string, number>();
    if (visible.length > 0) {
      const counts = await db
        .select({
          confessionId: inboxReplies.confessionId,
          count: sql<number>`count(*)::int`,
        })
        .from(inboxReplies)
        .where(
          inArray(
            inboxReplies.confessionId,
            visible.map((r) => r.id),
          ),
        )
        .groupBy(inboxReplies.confessionId);
      for (const c of counts) replyCounts.set(c.confessionId, c.count);
    }

    return Response.json({
      unreadCount: visible.filter((r) => !r.isRead).length,
      confessions: visible.map((r) => ({
        id: r.id,
        body: r.body,
        reaction: r.reaction ?? null,
        isRead: r.isRead,
        isFavorite: r.isFavorite,
        createdAt: r.createdAt.toISOString(),
        replyCount: replyCounts.get(r.id) ?? 0,
        senderKnown: r.senderUserId !== null,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
