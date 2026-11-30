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
 * POST /api/conversations/:id/accept — accept a message request. Only
 * the pending recipient can accept; both members become active.
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid conversation id.");

    const db = getDb();
    // Atomic transition (re-audit 2.3): a single conditional UPDATE
    // that only fires while the row is still 'request_pending'. A
    // concurrent accept/decline pair can no longer both pass a
    // read-then-write check — exactly one of them changes the row.
    const updated = await db
      .update(conversationMembers)
      .set({ status: "active" })
      .where(
        and(
          eq(conversationMembers.conversationId, id),
          eq(conversationMembers.userId, user.id),
          eq(conversationMembers.status, "request_pending"),
        ),
      )
      .returning({ id: conversationMembers.id });
    if (updated.length === 0) {
      // Nothing transitioned: either I'm not a member (404, same as a
      // missing conversation) or the request was already handled (409).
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
