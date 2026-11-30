import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  isBlockedEitherWay,
  isUuid,
  jsonError,
  requireUser,
} from "../../../lib/api-helpers";
import {
  conversationMessages,
  conversationSummary,
  membersWithProfiles,
  myMembership,
} from "../../../lib/conversations";
import { getDb } from "../../../lib/db";
import {
  conversationMembers,
  conversations,
  dmMessages,
} from "../../../lib/db/schema";
import { rateLimit } from "../../../lib/rate-limit";
import { assertSafeContent } from "../../../lib/safety";

/** Max messages the requester can send before the request is accepted. */
const PENDING_MESSAGE_LIMIT = 3;

const sendSchema = z.object({
  text: z.string().trim().min(1).max(1000),
});

async function loadConversation(id: string) {
  const db = getDb();
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, id))
    .limit(1);
  return conv ?? null;
}

/**
 * GET /api/conversations/:id — the conversation + its messages.
 * Members only; a declined membership sees nothing (404).
 */
export async function GET(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid conversation id.");

    const conv = await loadConversation(id);
    if (!conv) return jsonError(404, "That conversation no longer exists.");
    const db = getDb();
    const mine = await myMembership(db, id, user.id);
    if (!mine || mine.status === "declined") {
      return jsonError(404, "That conversation no longer exists.");
    }
    // Block enforcement (re-audit 1.3/2.2): a blocked 1:1 is invisible.
    if (!conv.isGroup) {
      const members = await membersWithProfiles(db, id);
      const other = members.find((m) => m.member.userId !== user.id);
      if (other && (await isBlockedEitherWay(user.id, other.member.userId))) {
        return jsonError(404, "That conversation no longer exists.");
      }
    }

    const summary = await conversationSummary(db, user.id, conv, mine);
    const rows = await conversationMessages(db, id);
    return Response.json({
      conversation: summary,
      messages: rows.map((r) => ({
        id: r.message.id,
        text: r.message.text,
        createdAt: r.message.createdAt.toISOString(),
        senderAlias: r.senderAlias,
        senderAvatarUrl: r.senderAvatarUrl ?? null,
        isMine: r.message.senderId === user.id,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * POST /api/conversations/:id {text} — send a message.
 * - Active members message freely (safety filter + 60/min rate limit).
 * - While a 1:1 request is pending, only the requester may send, and
 *   only up to 3 messages; the recipient must accept before replying.
 */
export async function POST(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid conversation id.");

    if (!(await rateLimit(`dm:${user.id}`, 60, 60 * 1000))) {
      return jsonError(429, "You're sending messages too fast — slow down a moment.");
    }

    const body = sendSchema.parse(await request.json());
    assertSafeContent(body.text, "Message");

    const conv = await loadConversation(id);
    if (!conv) return jsonError(404, "That conversation no longer exists.");
    const db = getDb();
    const mine = await myMembership(db, id, user.id);
    if (!mine || mine.status === "declined") {
      return jsonError(404, "That conversation no longer exists.");
    }
    if (mine.status === "request_pending") {
      return jsonError(403, "Accept the request before you reply.");
    }

    let pendingCapApplies = false;
    if (!conv.isGroup) {
      const members = await membersWithProfiles(db, id);
      const other = members.find((m) => m.member.userId !== user.id)?.member;
      // Block enforcement (re-audit 1.3/2.2): no sends across a block.
      if (other && (await isBlockedEitherWay(user.id, other.userId))) {
        return jsonError(403, "You can't message this person.");
      }
      if (other?.status === "declined") {
        return jsonError(403, "This conversation is closed.");
      }
      if (other?.status === "request_pending") {
        pendingCapApplies = true;
      }
    }

    let message: typeof dmMessages.$inferSelect;
    if (pendingCapApplies) {
      // I'm the requester in a still-pending request: the 3-message
      // cap is enforced atomically (re-audit 2.4) — lock my membership
      // row, then count + insert in the same transaction, so
      // concurrent sends can't each slip under the cap.
      const inserted = await db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT id FROM conversation_members WHERE conversation_id = ${id} AND user_id = ${user.id} FOR UPDATE`,
        );
        const sent = await tx
          .select({ id: dmMessages.id })
          .from(dmMessages)
          .where(
            and(
              eq(dmMessages.conversationId, id),
              eq(dmMessages.senderId, user.id),
            ),
          );
        if (sent.length >= PENDING_MESSAGE_LIMIT) return null;
        const [row] = await tx
          .insert(dmMessages)
          .values({ conversationId: id, senderId: user.id, text: body.text })
          .returning();
        return row;
      });
      if (!inserted) {
        return jsonError(
          403,
          "You can send up to 3 messages until they accept your request.",
        );
      }
      message = inserted;
    } else {
      const [row] = await db
        .insert(dmMessages)
        .values({ conversationId: id, senderId: user.id, text: body.text })
        .returning();
      message = row;
    }

    return Response.json(
      {
        message: {
          id: message.id,
          text: message.text,
          createdAt: message.createdAt.toISOString(),
          senderAlias: auth.profile.alias,
          senderAvatarUrl: auth.profile.avatarUrl ?? null,
          isMine: true,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * DELETE /api/conversations/:id — leave the conversation.
 * Groups: removes only my membership (normal per-member leave).
 * 1:1s: closes the conversation for BOTH sides (re-audit 2.1) — the
 * conversation row is deleted and its messages/memberships cascade,
 * so the other person isn't left with a ghost thread they can still
 * post into. Only a member can close a 1:1 this way.
 */
export async function DELETE(request: Request, { id }: { id: string }) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    if (!isUuid(id)) return jsonError(400, "Invalid conversation id.");

    const db = getDb();
    const conv = await loadConversation(id);
    const mine = conv ? await myMembership(db, id, user.id) : null;
    if (conv && mine && !conv.isGroup) {
      await db.delete(conversations).where(eq(conversations.id, id));
      return Response.json({ ok: true });
    }
    await db
      .delete(conversationMembers)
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
