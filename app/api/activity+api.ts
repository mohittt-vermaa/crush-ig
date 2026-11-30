import { and, desc, eq, inArray, ne, or } from "drizzle-orm";
import {
  blockedPeerIds,
  handleRouteError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import {
  claims,
  inboxConfessions,
  inboxReplies,
  messages,
  postHearts,
  posts,
  profiles,
} from "../../lib/db/schema";
import { withDefaultPrefs } from "../../lib/profile";

interface ActivityItem {
  id: string;
  type:
    | "heart"
    | "claim"
    | "claim_result"
    | "message"
    | "inbox"
    | "inbox_reply";
  alias: string;
  /** The other profile's picture, when the event names one (inbox events are anonymous → null). */
  avatarUrl: string | null;
  postId?: string;
  claimId?: string;
  inboxId?: string;
  createdAt: string;
  summary: string;
}

/**
 * GET /api/activity — my notifications, derived from existing tables:
 * hearts on my posts, claims on my posts, outcomes of claims I made, and
 * recent messages in my accepted chats. Aliases only, newest first.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;
    const db = getDb();
    const blocked = new Set(await blockedPeerIds(user.id));
    const items: ActivityItem[] = [];
    // Notification preferences gate whole event kinds — a kind the user
    // switched off in Settings never appears here.
    const prefs = withDefaultPrefs(profile.notificationPrefs);

    // --- Hearts on my posts (not my own) ---
    const heartRows = await db
      .select({
        heart: postHearts,
        alias: profiles.alias,
        avatarUrl: profiles.avatarUrl,
        authorId: posts.authorId,
      })
      .from(postHearts)
      .innerJoin(posts, eq(posts.id, postHearts.postId))
      .innerJoin(profiles, eq(profiles.userId, postHearts.userId))
      .where(and(eq(posts.authorId, user.id), ne(postHearts.userId, user.id)))
      .orderBy(desc(postHearts.createdAt))
      .limit(30);
    for (const r of heartRows) {
      if (blocked.has(r.heart.userId)) continue;
      items.push({
        id: `heart:${r.heart.id}`,
        type: "heart",
        alias: r.alias,
        avatarUrl: r.avatarUrl ?? null,
        postId: r.heart.postId,
        createdAt: r.heart.createdAt.toISOString(),
        summary: `${r.alias} hearted your confession`,
      });
    }

    // --- Claims on my posts (pref: claims) ---
    const claimRows = !prefs.claims
      ? []
      : await db
          .select({
            claim: claims,
            alias: profiles.alias,
            avatarUrl: profiles.avatarUrl,
          })
          .from(claims)
          .innerJoin(posts, eq(posts.id, claims.postId))
          .innerJoin(profiles, eq(profiles.userId, claims.claimantId))
          .where(eq(posts.authorId, user.id))
          .orderBy(desc(claims.createdAt))
          .limit(30);
    for (const r of claimRows) {
      if (blocked.has(r.claim.claimantId)) continue;
      const verb =
        r.claim.status === "pending"
          ? "thinks your confession might be about them"
          : r.claim.status === "accepted"
            ? "claimed your confession — you accepted, say hi!"
            : "claimed your confession (declined)";
      items.push({
        id: `claim:${r.claim.id}`,
        type: "claim",
        alias: r.alias,
        avatarUrl: r.avatarUrl ?? null,
        postId: r.claim.postId,
        claimId: r.claim.id,
        createdAt: r.claim.createdAt.toISOString(),
        summary: `${r.alias} ${verb}`,
      });
    }

    // --- Outcomes of claims I made (pref: claims) ---
    const myResolved = !prefs.claims
      ? []
      : await db
          .select({
            claim: claims,
            alias: profiles.alias,
            avatarUrl: profiles.avatarUrl,
            authorId: posts.authorId,
          })
          .from(claims)
          .innerJoin(posts, eq(posts.id, claims.postId))
          .innerJoin(profiles, eq(profiles.userId, posts.authorId))
          .where(
            and(
              eq(claims.claimantId, user.id),
              inArray(claims.status, ["accepted", "declined"]),
            ),
          )
          .orderBy(desc(claims.updatedAt))
          .limit(30);
    for (const r of myResolved) {
      if (blocked.has(r.authorId)) continue;
      items.push({
        id: `claim_result:${r.claim.id}`,
        type: "claim_result",
        alias: r.alias,
        avatarUrl: r.avatarUrl ?? null,
        postId: r.claim.postId,
        claimId: r.claim.id,
        createdAt: r.claim.updatedAt.toISOString(),
        summary:
          r.claim.status === "accepted"
            ? `${r.alias} accepted your claim — you can chat now`
            : `${r.alias} declined your claim`,
      });
    }

    // --- Recent messages in my accepted chats (pref: claims) ---
    const myAccepted = !prefs.claims
      ? []
      : await db
          .select({ claim: claims, post: posts })
          .from(claims)
          .innerJoin(posts, eq(posts.id, claims.postId))
          .where(
            and(
              eq(claims.status, "accepted"),
              or(eq(claims.claimantId, user.id), eq(posts.authorId, user.id)),
            ),
          );
    if (myAccepted.length > 0) {
      const claimIds = myAccepted.map((r) => r.claim.id);
      const msgRows = await db
        .select({
          message: messages,
          alias: profiles.alias,
          avatarUrl: profiles.avatarUrl,
        })
        .from(messages)
        .innerJoin(profiles, eq(profiles.userId, messages.senderId))
        .where(
          and(
            inArray(messages.claimId, claimIds),
            ne(messages.senderId, user.id),
          ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(30);
      for (const r of msgRows) {
        if (blocked.has(r.message.senderId)) continue;
        items.push({
          id: `message:${r.message.id}`,
          type: "message",
          alias: r.alias,
          avatarUrl: r.avatarUrl ?? null,
          postId: r.message.postId,
          claimId: r.message.claimId,
          createdAt: r.message.createdAt.toISOString(),
          summary: `${r.alias} sent you a message`,
        });
      }
    }

    // --- New confessions in my personal-link inbox (pref: inbox) ---
    if (prefs.inbox) {
      const inboxRows = await db
        .select()
        .from(inboxConfessions)
        .where(eq(inboxConfessions.recipientId, user.id))
        .orderBy(desc(inboxConfessions.createdAt))
        .limit(30);
      for (const r of inboxRows) {
        if (r.senderUserId && blocked.has(r.senderUserId)) continue;
        items.push({
          id: `inbox:${r.id}`,
          type: "inbox",
          alias: "Someone",
          avatarUrl: null,
          inboxId: r.id,
          createdAt: r.createdAt.toISOString(),
          summary: "You received a new anonymous confession",
        });
      }
    }

    // --- Sender replies on my inbox confessions (pref: replies) ---
    if (prefs.replies) {
      const replyRows = await db
        .select({
          reply: inboxReplies,
          senderUserId: inboxConfessions.senderUserId,
        })
        .from(inboxReplies)
        .innerJoin(
          inboxConfessions,
          eq(inboxConfessions.id, inboxReplies.confessionId),
        )
        .where(
          and(
            eq(inboxConfessions.recipientId, user.id),
            eq(inboxReplies.authorRole, "sender"),
          ),
        )
        .orderBy(desc(inboxReplies.createdAt))
        .limit(30);
      for (const r of replyRows) {
        if (r.senderUserId && blocked.has(r.senderUserId)) continue;
        items.push({
          id: `inbox_reply:${r.reply.id}`,
          type: "inbox_reply",
          alias: "Someone",
          avatarUrl: null,
          inboxId: r.reply.confessionId,
          createdAt: r.reply.createdAt.toISOString(),
          summary: "An anonymous sender replied to your confession",
        });
      }
    }

    items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return Response.json({ items: items.slice(0, 50) });
  } catch (err) {
    return handleRouteError(err);
  }
}
