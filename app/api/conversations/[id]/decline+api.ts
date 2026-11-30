import { and, eq } from "drizzle-orm";
import {
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../../../lib/api-helpers";
import { myMembership } from "../../../../lib/conversations";
import { getDb } from "../../../../lib/db";
import { conversationMembers } from "../../../../lib/db/schema";

/**
 * POST /api/conversations/:id/decline — decline a message request. The
 * conversation becomes hidden from both sides, and the requester
 * cannot re-request for 7 days (declined_at drives the cooldown in
 * POST /api/conversations).
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid conversation id.");

    const db = getDb();
    // Atomic transition (re-audit 2.3): a single conditional UPDATE
    // that only fires while the row is still 'request_pending' — a
    // concurrent accept can't also succeed against the same request.
    const updated = await db
      .update(conversationMembers)
      .set({ status: "declined", declinedAt: new Date() })
      .where(
        and(
          eq(conversationMembers.conversationId, id),
          eq(conversationMembers.userId, user.id),
          eq(conversationMembers.status, "request_pending"),
        ),
      )
      .returning({ id: conversationMembers.id });
    if (updated.length === 0) {
      const mine = await myMembership(db, id, user.id);
      if (!mine || mine.status === "declined") {
        return jsonError(404, "That conversation no longer exists.");
      }
      return jsonError(409, "This request was already handled.");
    }
    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
