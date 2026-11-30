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

/** POST /api/conversations/:id/read — mark the conversation read for me. */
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

    await db
      .update(conversationMembers)
      .set({ lastReadAt: new Date() })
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
