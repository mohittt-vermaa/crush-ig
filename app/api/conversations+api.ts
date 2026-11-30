import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  blockedPeerIds,
  handleRouteError,
  isBlockedEitherWay,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import {
  conversationSummary,
  findOneToOne,
  hasActiveOneToOne,
  membersWithProfiles,
} from "../../lib/conversations";
import { getDb } from "../../lib/db";
import {
  conversationMembers,
  conversations,
  dmMessages,
  follows,
  profiles,
} from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";

const DECLINE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;

const createSchema = z.object({
  // 1:1 — target by userId or (what the UI uses) alias.
  userId: z.string().min(1).optional(),
  alias: z.string().trim().min(1).max(48).optional(),
  // Group — title + at least 2 other members.
  title: z.string().trim().min(1).max(80).optional(),
  memberIds: z.array(z.string().min(1)).min(2).max(20).optional(),
  memberAliases: z.array(z.string().trim().min(1).max(48)).min(2).max(20).optional(),
});

type Db = ReturnType<typeof getDb>;

/** Resolve a target (userId or alias) to a profile row. */
async function resolveProfile(
  db: Db,
  ref: { userId?: string; alias?: string },
) {
  if (ref.userId) {
    const [p] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, ref.userId))
      .limit(1);
    return p ?? null;
  }
  if (ref.alias) {
    const [p] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.alias, ref.alias))
      .limit(1);
    return p ?? null;
  }
  return null;
}

/**
 * GET /api/conversations — my active conversations (newest activity
 * first, with last message + unread counts) and my pending incoming
 * requests separately. Declined conversations are hidden from both
 * sides. Aliases only.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();

    const myRows = await db
      .select({ member: conversationMembers, conversation: conversations })
      .from(conversationMembers)
      .innerJoin(
        conversations,
        eq(conversations.id, conversationMembers.conversationId),
      )
      .where(
        and(
          eq(conversationMembers.userId, user.id),
          inArray(conversationMembers.status, ["active", "request_pending"]),
        ),
      );

    const blocked = new Set(await blockedPeerIds(user.id));

    const active: Awaited<ReturnType<typeof conversationSummary>>[] = [];
    const requests: (Awaited<ReturnType<typeof conversationSummary>> & {
      messages: { id: string; text: string; createdAt: string }[];
    })[] = [];

    for (const row of myRows) {
      // A declined 1:1 request hides the conversation from BOTH sides
      // (the requester's own member row stays 'active' — the decline
      // lives on the recipient's row).
      if (!row.conversation.isGroup) {
        const members = await membersWithProfiles(db, row.conversation.id);
        if (members.some((m) => m.member.status === "declined")) continue;
        // Block enforcement (re-audit 1.3/2.2): if either side has
        // blocked the other, the 1:1 disappears from the list.
        const other = members.find((m) => m.member.userId !== user.id);
        if (other && blocked.has(other.member.userId)) continue;
      }
      const summary = await conversationSummary(
        db,
        user.id,
        row.conversation,
        row.member,
      );
      if (row.member.status === "active") {
        active.push(summary);
      } else {
        // A request is incoming only when I'm not the creator.
        if (row.conversation.createdBy !== user.id) {
          const msgs = await db
            .select()
            .from(dmMessages)
            .where(eq(dmMessages.conversationId, row.conversation.id))
            .orderBy(dmMessages.createdAt);
          requests.push({
            ...summary,
            messages: msgs.map((m) => ({
              id: m.id,
              text: m.text,
              createdAt: m.createdAt.toISOString(),
            })),
          });
        }
      }
    }

    active.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return Response.json({ conversations: active, requests });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * Create (or revive) a 1:1 conversation in request-pending state.
 *
 * The whole find-or-create runs in ONE transaction serialized by a
 * Postgres advisory lock keyed on the canonical (sorted) user pair
 * (re-audit 2.5): two concurrent creates for the same pair can no
 * longer both miss the lookup and insert duplicate conversations.
 */
async function createOrReviveOneToOne(
  db: Db,
  me: string,
  targetId: string,
) {
  const [lo, hi] = me < targetId ? [me, targetId] : [targetId, me];
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${"dm:" + lo + ":" + hi}))`,
    );

    const existing = await findOneToOne(tx, me, targetId);
    if (existing) {
      const members = await membersWithProfiles(tx, existing.id);
      const myRow = members.find((m) => m.member.userId === me)?.member;
      const theirRow = members.find(
        (m) => m.member.userId === targetId,
      )?.member;
      if (!myRow || !theirRow) return existing;

      // They declined me and the 7-day cooldown is still running.
      if (
        theirRow.status === "declined" &&
        theirRow.declinedAt &&
        Date.now() - theirRow.declinedAt.getTime() < DECLINE_COOLDOWN_MS
      ) {
        return null; // signals cooldown → caller 403s
      }
      if (theirRow.status === "declined" || myRow.status === "declined") {
        // Cooldown over (or I was the one who declined and now I'm
        // reaching out): restart the request with me as the requester.
        await tx
          .update(conversations)
          .set({ createdBy: me })
          .where(eq(conversations.id, existing.id));
        await tx
          .update(conversationMembers)
          .set({ status: "active", declinedAt: null })
          .where(
            and(
              eq(conversationMembers.conversationId, existing.id),
              eq(conversationMembers.userId, me),
            ),
          );
        await tx
          .update(conversationMembers)
          .set({ status: "request_pending", declinedAt: null })
          .where(
            and(
              eq(conversationMembers.conversationId, existing.id),
              eq(conversationMembers.userId, targetId),
            ),
          );
      }
      return existing;
    }

    const [conv] = await tx
      .insert(conversations)
      .values({ isGroup: false, title: null, createdBy: me })
      .returning();
    await tx.insert(conversationMembers).values([
      { conversationId: conv.id, userId: me, status: "active" },
      { conversationId: conv.id, userId: targetId, status: "request_pending" },
    ]);
    return conv;
  });
}

/**
 * POST /api/conversations — start a conversation.
 * 1:1: {userId} or {alias} → creates/reuses a conversation in the
 * message-request state (I'm active, they're request_pending).
 * Group: {title, memberIds|memberAliases} → everyone joins active;
 * each member must follow me or share an active 1:1 with me.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!(await rateLimit(`conv-create:${user.id}`, 20, 60 * 60 * 1000))) {
      return jsonError(429, "You're starting conversations too fast — try again in a bit.");
    }

    const body = createSchema.parse(await request.json());
    const db = getDb();
    const isGroup = !!(body.title || body.memberIds || body.memberAliases);

    if (!isGroup) {
      const target = await resolveProfile(db, {
        userId: body.userId,
        alias: body.alias,
      });
      if (!target) return jsonError(404, "That alias doesn't exist.");
      if (target.userId === user.id) {
        return jsonError(400, "You can't message yourself.");
      }
      if (await isBlockedEitherWay(user.id, target.userId)) {
        return jsonError(404, "That alias doesn't exist.");
      }
      const conv = await createOrReviveOneToOne(db, user.id, target.userId);
      if (!conv) {
        return jsonError(
          403,
          "You can't message them right now — try again in a few days.",
        );
      }
      return Response.json({ conversationId: conv.id }, { status: 201 });
    }

    // ---- Group ----
    if (!body.title) return jsonError(400, "Give the group a title.");
    assertSafeContent(body.title, "Group title");
    const refs: { userId?: string; alias?: string }[] = body.memberIds
      ? body.memberIds.map((userId) => ({ userId }))
      : (body.memberAliases ?? []).map((alias) => ({ alias }));
    if (refs.length < 2) {
      return jsonError(400, "A group needs at least 2 other people.");
    }
    if (refs.length > 20) {
      return jsonError(400, "A group can have at most 20 other people.");
    }

    const memberIds: string[] = [];
    for (const ref of refs) {
      const p = await resolveProfile(db, ref);
      if (!p) return jsonError(404, "One of those aliases doesn't exist.");
      if (p.userId === user.id) {
        return jsonError(400, "You can't add yourself to the group.");
      }
      if (memberIds.includes(p.userId)) continue;
      if (await isBlockedEitherWay(user.id, p.userId)) {
        return jsonError(404, "One of those aliases doesn't exist.");
      }
      // Eligibility: they follow me, or we share an active 1:1.
      const [followsMe] = await db
        .select({ id: follows.id })
        .from(follows)
        .where(
          and(
            eq(follows.followerId, p.userId),
            eq(follows.followeeId, user.id),
          ),
        )
        .limit(1);
      if (!followsMe && !(await hasActiveOneToOne(db, user.id, p.userId))) {
        return jsonError(
          400,
          `${p.alias} can't be added yet — they need to follow you or have an active chat with you first.`,
        );
      }
      memberIds.push(p.userId);
    }
    if (memberIds.length < 2) {
      return jsonError(400, "A group needs at least 2 other people.");
    }

    // Group + all memberships in ONE transaction (re-audit 2.6): a
    // failure part-way can no longer leave an orphan conversation or
    // a partial member list. Members still join 'active' — auto-add
    // is the product decision; eligibility was checked above.
    const conv = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(conversations)
        .values({ isGroup: true, title: body.title, createdBy: user.id })
        .returning();
      await tx.insert(conversationMembers).values([
        {
          conversationId: created.id,
          userId: user.id,
          status: "active" as const,
        },
        ...memberIds.map((userId) => ({
          conversationId: created.id,
          userId,
          status: "active" as const,
        })),
      ]);
      return created;
    });
    return Response.json({ conversationId: conv.id }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
