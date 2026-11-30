import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./db/schema";
import {
  conversationMembers,
  conversations,
  dmMessages,
  profiles,
} from "./db/schema";

type Db = NodePgDatabase<typeof schema>;
type ConversationRow = typeof conversations.$inferSelect;
type MemberRow = typeof conversationMembers.$inferSelect;

export interface ConversationMemberView {
  alias: string;
  avatarUrl: string | null;
  isMe: boolean;
  status: string;
}

export interface ConversationSummary {
  id: string;
  isGroup: boolean;
  /** Group title, or the other person's alias for a 1:1. */
  title: string;
  /** Other members (aliases only). */
  members: ConversationMemberView[];
  myStatus: string;
  lastMessage: {
    text: string;
    createdAt: string;
    senderAlias: string;
    isMine: boolean;
  } | null;
  unreadCount: number;
  updatedAt: string;
}

/** All member rows of a conversation, joined with aliases. */
export async function membersWithProfiles(db: Db, conversationId: string) {
  return db
    .select({ member: conversationMembers, profile: profiles })
    .from(conversationMembers)
    .innerJoin(profiles, eq(profiles.userId, conversationMembers.userId))
    .where(eq(conversationMembers.conversationId, conversationId));
}

export async function myMembership(
  db: Db,
  conversationId: string,
  userId: string,
): Promise<MemberRow | null> {
  const [row] = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, conversationId),
        eq(conversationMembers.userId, userId),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** The existing 1:1 conversation between two users, if any. */
export async function findOneToOne(
  db: Db,
  a: string,
  b: string,
): Promise<ConversationRow | null> {
  const mine = await db
    .select({ conversationId: conversationMembers.conversationId })
    .from(conversationMembers)
    .where(eq(conversationMembers.userId, a));
  if (mine.length === 0) return null;
  const ids = mine.map((m) => m.conversationId);
  const shared = await db
    .select({ conversationId: conversationMembers.conversationId })
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.userId, b),
        inArray(conversationMembers.conversationId, ids),
      ),
    );
  if (shared.length === 0) return null;
  const [conv] = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.isGroup, false),
        inArray(
          conversations.id,
          shared.map((s) => s.conversationId),
        ),
      ),
    )
    .limit(1);
  return conv ?? null;
}

/** Whether two users share an ACTIVE 1:1 conversation. */
export async function hasActiveOneToOne(
  db: Db,
  a: string,
  b: string,
): Promise<boolean> {
  const conv = await findOneToOne(db, a, b);
  if (!conv) return false;
  const rows = await db
    .select({ userId: conversationMembers.userId, status: conversationMembers.status })
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, conv.id));
  return (
    rows.length === 2 && rows.every((r) => r.status === "active")
  );
}

/** Serialize a conversation for the list views (aliases only). */
export async function conversationSummary(
  db: Db,
  viewerId: string,
  conv: ConversationRow,
  myRow: MemberRow,
): Promise<ConversationSummary> {
  const members = await membersWithProfiles(db, conv.id);
  const memberViews: ConversationMemberView[] = members.map((m) => ({
    alias: m.profile.alias,
    avatarUrl: m.profile.avatarUrl ?? null,
    isMe: m.member.userId === viewerId,
    status: m.member.status,
  }));
  const others = memberViews.filter((m) => !m.isMe);

  const [last] = await db
    .select({ message: dmMessages, senderAlias: profiles.alias })
    .from(dmMessages)
    .innerJoin(profiles, eq(profiles.userId, dmMessages.senderId))
    .where(eq(dmMessages.conversationId, conv.id))
    .orderBy(desc(dmMessages.createdAt))
    .limit(1);

  const since = myRow.lastReadAt ?? new Date(0);
  const [unread] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(dmMessages)
    .where(
      and(
        eq(dmMessages.conversationId, conv.id),
        gt(dmMessages.createdAt, since),
        sql`${dmMessages.senderId} <> ${viewerId}`,
      ),
    );

  return {
    id: conv.id,
    isGroup: conv.isGroup,
    title: conv.isGroup
      ? (conv.title ?? "Group")
      : (others[0]?.alias ?? "Conversation"),
    members: memberViews,
    myStatus: myRow.status,
    lastMessage: last
      ? {
          text: last.message.text,
          createdAt: last.message.createdAt.toISOString(),
          senderAlias: last.senderAlias,
          isMine: last.message.senderId === viewerId,
        }
      : null,
    unreadCount: unread?.count ?? 0,
    updatedAt: (last?.message.createdAt ?? conv.createdAt).toISOString(),
  };
}

/** Messages of a conversation, oldest → newest (capped). */
export async function conversationMessages(db: Db, conversationId: string) {
  return db
    .select({ message: dmMessages, senderAlias: profiles.alias, senderAvatarUrl: profiles.avatarUrl })
    .from(dmMessages)
    .innerJoin(profiles, eq(profiles.userId, dmMessages.senderId))
    .where(eq(dmMessages.conversationId, conversationId))
    .orderBy(asc(dmMessages.createdAt))
    .limit(500);
}
