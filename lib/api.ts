import { Platform } from "react-native";
import { authClient, getBaseUrl } from "./auth-client";

/**
 * Client-side fetch for our own API routes. On web the session cookie rides
 * along automatically; on native we attach the Better Auth cookie stored by
 * the Expo client plugin.
 */
export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string>) ?? {}),
  };
  if (Platform.OS !== "web") {
    const cookie = await authClient.getCookie();
    if (cookie) headers.Cookie = cookie;
  }
  const res = await fetch(`${getBaseUrl()}${path}`, {
    ...init,
    headers,
    credentials: "include",
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
  } & T;
  if (!res.ok) {
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
  return data;
}

// ---- Shared response types (aliases only — never real identities) ----

export interface FeedPost {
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
  authorAvatarUrl: string | null;
  isMine: boolean;
  claimCount: number;
  myClaimStatus: string | null;
  heartCount: number;
  heartedByMe: boolean;
  bookmarkedByMe: boolean;
  commentCount: number;
}

export interface PostDetailPost extends FeedPost {
  authorFollowerCount: number;
  authorFollowedByMe: boolean;
  authorBio: string | null;
}

export interface CommentView {
  id: string;
  postId: string;
  body: string;
  createdAt: string;
  authorAlias: string;
  authorAvatarUrl: string | null;
  isMine: boolean;
}

export interface StoryPollOption {
  id: string;
  text: string;
  position: number;
  /** Null while results are hidden (before voting, for non-authors). */
  votes: number | null;
  percent: number | null;
}

export interface StoryPoll {
  id: string;
  question: string;
  options: StoryPollOption[];
  myVoteOptionId: string | null;
  totalVotes: number | null;
}

export interface StoryItem {
  id: string;
  text: string;
  gradientKey: string;
  mediaUrl: string | null;
  mediaType: string | null;
  audience: string;
  createdAt: string;
  expiresAt: string;
  poll: StoryPoll | null;
}

export interface StoryGroup {
  alias: string;
  avatarUrl: string | null;
  isMine: boolean;
  /** True when the group contains a close-friends story (green ring). */
  hasCloseFriends: boolean;
  latestAt: string;
  storyIds: string[];
  stories: StoryItem[];
}

export interface NoteView {
  id: string;
  text: string;
  createdAt: string;
  expiresAt: string;
  authorAlias: string;
  authorAvatarUrl: string | null;
  isMine: boolean;
}

export interface CloseFriendCandidate {
  alias: string;
  avatarUrl: string | null;
  isCloseFriend: boolean;
}

/** One row of a followers/following list (GET .../connections). */
export interface ConnectionProfile {
  alias: string;
  avatarUrl: string | null;
  bio: string | null;
  /** Whether the viewer follows this person. */
  isFollowing: boolean;
  isMe: boolean;
}

export interface HighlightView {
  id: string;
  title: string;
  createdAt: string;
  coverMediaUrl: string | null;
  coverGradientKey: string;
  stories: StoryItem[];
}

export interface ConversationMemberView {
  alias: string;
  avatarUrl: string | null;
  isMe: boolean;
  status: string;
}

export interface ConversationSummary {
  id: string;
  isGroup: boolean;
  title: string;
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

export interface ConversationRequest extends ConversationSummary {
  messages: { id: string; text: string; createdAt: string }[];
}

export interface DmMessageView {
  id: string;
  text: string;
  createdAt: string;
  senderAlias: string;
  senderAvatarUrl: string | null;
  isMine: boolean;
}

export interface ExploreAlias {
  alias: string;
  avatarUrl: string | null;
  bio: string | null;
  followerCount: number;
  followedByMe: boolean;
  postCount: number;
}

export interface ActivityItem {
  id: string;
  type:
    | "heart"
    | "claim"
    | "claim_result"
    | "message"
    | "inbox"
    | "inbox_reply";
  alias: string;
  avatarUrl: string | null;
  postId?: string;
  claimId?: string;
  inboxId?: string;
  createdAt: string;
  summary: string;
}

export interface NotificationPrefs {
  inbox: boolean;
  replies: boolean;
  claims: boolean;
}

export interface InboxConfession {
  id: string;
  body: string;
  reaction: string | null;
  isRead: boolean;
  isFavorite: boolean;
  createdAt: string;
  replyCount: number;
  senderKnown: boolean;
}

export interface InboxReply {
  id?: string;
  authorRole: "owner" | "sender";
  body: string;
  createdAt: string;
}

/** Reactions a recipient can leave on an inbox confession (mirrors schema). */
export const INBOX_REACTIONS = ["❤️", "😂", "😮", "😢", "🔥"] as const;

export interface PublicLinkInfo {
  alias: string;
  avatarUrl: string | null;
  bio: string | null;
  gradientKey: string;
  linkEnabled: boolean;
}

export interface ClaimView {
  id: string;
  postId: string;
  note: string;
  status: string;
  createdAt: string;
  claimantAlias: string;
  isMine: boolean;
}

export interface ChatView {
  claimId: string;
  postId: string;
  targetLabel: string;
  otherAlias: string;
  otherAvatarUrl: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
}

export interface MyData {
  /** True when the signed-in account is a moderation admin (server-set). */
  isAdmin: boolean;
  profile: {
    alias: string;
    bio: string | null;
    avatarUrl: string | null;
    linkSlug: string;
    linkEnabled: boolean;
    notificationPrefs: NotificationPrefs;
    /** True when a moderator has suspended this account. */
    banned: boolean;
  };
  stats: { posts: number; followers: number; following: number };
  myPosts: (FeedPost & { claims: ClaimView[] })[];
  myClaims: (ClaimView & { targetLabel: string })[];
  chats: ChatView[];
}

/** One row of the admin moderation queue (aliases only, like everything). */
export interface AdminReportView {
  id: string;
  reason: string;
  details: string | null;
  status: string;
  createdAt: string;
  resolvedAt: string | null;
  reporterAlias: string;
  targetType: "post" | "message";
  targetId: string;
  /** Snippet of the reported content, or "content already removed". */
  targetPreview: string;
  /** Alias of the reported content's author; null if content is gone. */
  targetAuthorAlias: string | null;
}

export interface MessageView {
  id: string;
  body: string;
  createdAt: string;
  senderAlias: string;
  isMine: boolean;
}
