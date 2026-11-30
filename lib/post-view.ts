import { and, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./db/schema";
import {
  bookmarks,
  claims,
  comments,
  follows,
  postHearts,
  posts,
} from "./db/schema";

type Db = NodePgDatabase<typeof schema>;
type PostRow = typeof posts.$inferSelect;

export interface FeedItem {
  id: string;
  targetLabel: string;
  context: string;
  category: string;
  status: string;
  kind: string;
  motion: string;
  gradientKey: string | null;
  /** The daily prompt this post answers, or null. */
  promptText: string | null;
  mediaUrl: string | null;
  mediaType: string | null;
  isReel: boolean;
  createdAt: string;
  authorAlias: string;
  /** Author's profile picture (own uploaded photo), or null for the gradient avatar. */
  authorAvatarUrl: string | null;
  isMine: boolean;
  claimCount: number;
  myClaimStatus: string | null;
  heartCount: number;
  heartedByMe: boolean;
  bookmarkedByMe: boolean;
  commentCount: number;
}

/**
 * Decorate post rows (each paired with its author's alias) with claim and
 * heart/bookmark state for the given viewer. Input order is preserved.
 * Aliases only — no real identities are ever read here.
 */
export async function toFeedItems(
  db: Db,
  viewerId: string,
  rows: { post: PostRow; authorAlias: string; authorAvatarUrl?: string | null }[],
): Promise<FeedItem[]> {
  if (rows.length === 0) return [];
  const postIds = rows.map((r) => r.post.id);

  const claimCounts = await db
    .select({
      postId: claims.postId,
      count: sql<number>`count(*)::int`,
    })
    .from(claims)
    .where(inArray(claims.postId, postIds))
    .groupBy(claims.postId);
  const claimCountByPost = new Map(claimCounts.map((c) => [c.postId, c.count]));

  const heartCounts = await db
    .select({
      postId: postHearts.postId,
      count: sql<number>`count(*)::int`,
    })
    .from(postHearts)
    .where(inArray(postHearts.postId, postIds))
    .groupBy(postHearts.postId);
  const heartCountByPost = new Map(heartCounts.map((c) => [c.postId, c.count]));

  const myHearts = await db
    .select({ postId: postHearts.postId })
    .from(postHearts)
    .where(
      and(eq(postHearts.userId, viewerId), inArray(postHearts.postId, postIds)),
    );
  const heartedByMe = new Set(myHearts.map((h) => h.postId));

  const myBookmarks = await db
    .select({ postId: bookmarks.postId })
    .from(bookmarks)
    .where(
      and(eq(bookmarks.userId, viewerId), inArray(bookmarks.postId, postIds)),
    );
  const bookmarkedByMe = new Set(myBookmarks.map((b) => b.postId));

  const commentCounts = await db
    .select({
      postId: comments.postId,
      count: sql<number>`count(*)::int`,
    })
    .from(comments)
    .where(inArray(comments.postId, postIds))
    .groupBy(comments.postId);
  const commentCountByPost = new Map(
    commentCounts.map((c) => [c.postId, c.count]),
  );

  const myClaims = await db
    .select({ postId: claims.postId, status: claims.status })
    .from(claims)
    .where(
      and(eq(claims.claimantId, viewerId), inArray(claims.postId, postIds)),
    );
  const myClaimByPost = new Map(myClaims.map((c) => [c.postId, c.status]));

  return rows.map((r) => ({
    id: r.post.id,
    targetLabel: r.post.targetLabel,
    context: r.post.context,
    category: r.post.category,
    status: r.post.status,
    kind: r.post.kind,
    motion: r.post.motion,
    gradientKey: r.post.gradientKey ?? null,
    promptText: r.post.promptText ?? null,
    mediaUrl: r.post.mediaUrl ?? null,
    mediaType: r.post.mediaType ?? null,
    isReel: r.post.kind === "reel",
    createdAt: r.post.createdAt.toISOString(),
    authorAlias: r.authorAlias,
    authorAvatarUrl: r.authorAvatarUrl ?? null,
    isMine: r.post.authorId === viewerId,
    claimCount: claimCountByPost.get(r.post.id) ?? 0,
    myClaimStatus: myClaimByPost.get(r.post.id) ?? null,
    heartCount: heartCountByPost.get(r.post.id) ?? 0,
    heartedByMe: heartedByMe.has(r.post.id),
    bookmarkedByMe: bookmarkedByMe.has(r.post.id),
    commentCount: commentCountByPost.get(r.post.id) ?? 0,
  }));
}

/** Follower count for a user + whether the viewer follows them. */
export async function followStats(
  db: Db,
  viewerId: string,
  targetUserId: string,
): Promise<{ followerCount: number; followedByMe: boolean }> {
  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(follows)
    .where(eq(follows.followeeId, targetUserId));
  let followedByMe = false;
  if (viewerId !== targetUserId) {
    const mine = await db
      .select({ id: follows.id })
      .from(follows)
      .where(
        and(
          eq(follows.followerId, viewerId),
          eq(follows.followeeId, targetUserId),
        ),
      )
      .limit(1);
    followedByMe = mine.length > 0;
  }
  return { followerCount: countRow?.count ?? 0, followedByMe };
}
