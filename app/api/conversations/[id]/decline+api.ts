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
    const mine = await myMembership(db, id, user.id);
    if (!mine || mine.status === "declined") {
      return jsonError(404, "That conversation no longer exists.");
    }
    if (mine.status !== "request_pending") {
      return jsonError(400, "Only a pending request can be declined.");
    }

    await db
      .update(conversationMembers)
      .set({ status: "declined", declinedAt: new Date() })
      .where(
        and(
          eq(conversationMembers.conversationId, id),
          eq(conversationMembers.userId, user.id),
        ),
      );
    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
