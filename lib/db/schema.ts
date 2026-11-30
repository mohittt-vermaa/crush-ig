import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

/**
 * CrushConfess data model — consent-first by design.
 *
 * There are deliberately NO location, address, phone, or contact columns
 * anywhere in this schema. A post can only carry a *vague* label for the
 * person it is about (e.g. "the guy in my 9am bio lecture") written by the
 * author about their own feelings. A "claim" is self-identification only:
 * the claimant says "this might be me" — nobody can submit information
 * about a third party, and no API ever returns a real name or email.
 */

// ---------------------------------------------------------------------------
// Better Auth core tables (standard Better Auth schema for the Drizzle
// adapter, provider "pg"). Kept in this file so drizzle-kit sees one schema.
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// ---------------------------------------------------------------------------
// App tables
// ---------------------------------------------------------------------------

/**
 * Notification preferences (stored on the profile). Each flag gates a real
 * behaviour: the Activity feed only includes the event kinds the user has
 * left on. Defaults: everything on.
 */
export interface NotificationPrefs {
  /** New confession received in the personal-link inbox. */
  inbox: boolean;
  /** Replies on my inbox confessions. */
  replies: boolean;
  /** Claims on my posts, claim outcomes, and chat messages. */
  claims: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  inbox: true,
  replies: true,
  claims: true,
};

/** One row per user: the anonymous alias that is the ONLY identity shown. */
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: "cascade" }),
  alias: varchar("alias", { length: 48 }).notNull().unique(),
  /** Optional self-description (max 150 chars, safety-screened, about-self only). */
  bio: text("bio"),
  /**
   * Optional profile picture: the user's OWN photo, uploaded through
   * /api/media/upload to our Vercel Blob store (the API rejects any URL
   * that isn't on the store's host). Null = gradient + initials avatar.
   */
  avatarUrl: text("avatar_url"),
  /**
   * Public slug for the personal confession link (/c/<slug>). Derived from
   * the alias + a random suffix; null only for rows that predate the
   * backfill (the API generates one lazily in that case).
   */
  linkSlug: varchar("link_slug", { length: 32 }).unique(),
  /** Whether the personal confession link accepts messages. */
  linkEnabled: boolean("link_enabled").notNull().default(true),
  /** Activity-feed notification preferences (see NotificationPrefs). */
  notificationPrefs: jsonb("notification_prefs")
    .$type<NotificationPrefs>()
    .notNull()
    .default(DEFAULT_NOTIFICATION_PREFS),
  /**
   * Moderation suspension (Phase 5B). A banned profile's owner gets a
   * 403 from every authenticated API route except GET /api/my (enforced
   * in lib/api-helpers requireUser) — they can still see their account
   * state and sign out, but cannot post, comment, claim, or message.
   */
  banned: boolean("banned").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const POST_CATEGORIES = [
  "school",
  "college",
  "work",
  "social",
  "online",
  "other",
] as const;
export type PostCategory = (typeof POST_CATEGORIES)[number];

export const POST_STATUSES = ["open", "claimed", "closed"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

/** A post is either a feed confession or a full-screen "reel" card. */
export const POST_KINDS = ["post", "reel"] as const;
export type PostKind = (typeof POST_KINDS)[number];

/** Entrance animation a reel card plays in the Reels viewer. */
export const REEL_MOTIONS = ["fade", "slide", "zoom"] as const;
export type ReelMotion = (typeof REEL_MOTIONS)[number];

/**
 * Media attached to a post or story: a photo or a video the author
 * uploaded themselves (stored in Vercel Blob; only its URL lives here).
 * `mediaType` is set if and only if `mediaUrl` is set — enforced in the
 * API schemas. Media is always the author's OWN upload, never a way to
 * submit a picture of someone else (see the Create-screen safety copy).
 */
export const MEDIA_TYPES = ["image", "video"] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/**
 * A confession. `targetLabel` is a vague description from the author's own
 * point of view — never a name, location, or contact detail (enforced again
 * server-side by lib/safety.ts).
 */
export const posts = pgTable(
  "posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    targetLabel: varchar("target_label", { length: 80 }).notNull(),
    context: text("context").notNull(),
    category: varchar("category", { length: 24 })
      .notNull()
      .default("other")
      .$type<PostCategory>(),
    status: varchar("status", { length: 16 })
      .notNull()
      .default("open")
      .$type<PostStatus>(),
    /** 'post' = feed confession (default), 'reel' = full-screen reel card. */
    kind: varchar("kind", { length: 16 })
      .notNull()
      .default("post")
      .$type<PostKind>(),
    /** Reel entrance animation ('fade' | 'slide' | 'zoom'); reels only. */
    motion: varchar("motion", { length: 16 })
      .notNull()
      .default("fade")
      .$type<ReelMotion>(),
    /**
     * The daily confession prompt this post answers, when the author
     * attached it from the composer. Server-validated: it can only ever
     * be the prompt of the day the post was created (see lib/prompts.ts)
     * — never free-form author text.
     */
    promptText: varchar("prompt_text", { length: 200 }),
    /** Named gradient (see lib/theme storyGradients) for reel cards. */
    gradientKey: varchar("gradient_key", { length: 32 }),
    /** Author-uploaded media (Vercel Blob URL); null for text-only posts. */
    mediaUrl: text("media_url"),
    /** 'image' | 'video' — set iff mediaUrl is set. */
    mediaType: varchar("media_type", { length: 16 }).$type<MediaType>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("posts_author_idx").on(t.authorId),
    index("posts_status_idx").on(t.status),
    index("posts_created_idx").on(t.createdAt),
    index("posts_kind_idx").on(t.kind),
  ],
);

export const CLAIM_STATUSES = ["pending", "accepted", "declined"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/**
 * A self-claim: "I think this might be me." The claimant can only speak for
 * themselves — `note` is about the claimant, never about anyone else.
 */
export const claims = pgTable(
  "claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    claimantId: text("claimant_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    note: text("note").notNull(),
    status: varchar("status", { length: 16 })
      .notNull()
      .default("pending")
      .$type<ClaimStatus>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("claims_post_claimant_unique").on(t.postId, t.claimantId),
    index("claims_post_idx").on(t.postId),
    index("claims_claimant_idx").on(t.claimantId),
  ],
);

/** Chat messages — only possible inside an ACCEPTED claim (enforced in API). */
export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    claimId: uuid("claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    senderId: text("sender_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("messages_claim_idx").on(t.claimId),
    index("messages_post_idx").on(t.postId),
    index("messages_created_idx").on(t.createdAt),
  ],
);

export const REPORT_STATUSES = ["open", "dismissed", "actioned"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reporterId: text("reporter_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    postId: uuid("post_id").references(() => posts.id, {
      onDelete: "cascade",
    }),
    messageId: uuid("message_id").references(() => messages.id, {
      onDelete: "cascade",
    }),
    reason: varchar("reason", { length: 64 }).notNull(),
    details: text("details"),
    /**
     * Moderation state (Phase 5B): 'open' until an admin dismisses the
     * report or acts on it ('actioned' = content removed and/or author
     * banned), at which point resolvedAt is stamped.
     */
    status: varchar("status", { length: 16 })
      .notNull()
      .default("open")
      .$type<ReportStatus>(),
    resolvedAt: timestamp("resolved_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("reports_reporter_idx").on(t.reporterId),
    index("reports_post_idx").on(t.postId),
    index("reports_status_idx").on(t.status),
  ],
);

/** A heart (like) on a confession. One per user per post. */
export const postHearts = pgTable(
  "post_hearts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("post_hearts_pair_unique").on(t.postId, t.userId),
    index("post_hearts_post_idx").on(t.postId),
    index("post_hearts_user_idx").on(t.userId),
  ],
);

/** A saved/bookmarked confession. One per user per post. */
export const bookmarks = pgTable(
  "bookmarks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bookmarks_pair_unique").on(t.postId, t.userId),
    index("bookmarks_post_idx").on(t.postId),
    index("bookmarks_user_idx").on(t.userId),
  ],
);

/**
 * An alias-level follow: follower follows followee. Only aliases are ever
 * exposed by the API — the underlying user ids stay server-side.
 */
export const follows = pgTable(
  "follows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    followerId: text("follower_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    followeeId: text("followee_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("follows_pair_unique").on(t.followerId, t.followeeId),
    index("follows_follower_idx").on(t.followerId),
    index("follows_followee_idx").on(t.followeeId),
  ],
);

/**
 * A "story": a short (max 140 chars, safety-screened) card that expires
 * 24 hours after posting — either a gradient text card, or the author's
 * OWN photo with the text as a caption overlay. Photos are the author's
 * own uploads only; report/block covers stories like everything else.
 */
/** Who can see a story: everyone, or only the author's close friends. */
export const STORY_AUDIENCES = ["everyone", "close_friends"] as const;
export type StoryAudience = (typeof STORY_AUDIENCES)[number];

export const stories = pgTable(
  "stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 140 }).notNull(),
    gradientKey: varchar("gradient_key", { length: 32 })
      .notNull()
      .default("sunset"),
    /**
     * 'everyone' (default) or 'close_friends' — a close-friends story is
     * only ever returned to its author and the author's close-friends
     * list (enforced in every story-reading API).
     */
    audience: varchar("audience", { length: 16 })
      .notNull()
      .default("everyone")
      .$type<StoryAudience>(),
    /** Author-uploaded photo (Vercel Blob URL); null for gradient stories. */
    mediaUrl: text("media_url"),
    /** 'image' — set iff mediaUrl is set (stories are photo-only). */
    mediaType: varchar("media_type", { length: 16 }).$type<MediaType>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [
    index("stories_author_idx").on(t.authorId),
    index("stories_expires_idx").on(t.expiresAt),
    index("stories_created_idx").on(t.createdAt),
  ],
);

/**
 * A public comment on a confession. The body is safety-screened like every
 * other user text. Deletable by the comment's author or the post's author
 * (author moderation), enforced in the API.
 */
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    postId: uuid("post_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("comments_post_idx").on(t.postId),
    index("comments_author_idx").on(t.authorId),
    index("comments_created_idx").on(t.createdAt),
  ],
);

export const blocks = pgTable(
  "blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    blockerId: text("blocker_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    blockedId: text("blocked_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("blocks_pair_unique").on(t.blockerId, t.blockedId),
    index("blocks_blocker_idx").on(t.blockerId),
    index("blocks_blocked_idx").on(t.blockedId),
  ],
);

/** Reactions a recipient can leave on an inbox confession. */
export const INBOX_REACTIONS = ["❤️", "😂", "😮", "😢", "🔥"] as const;
export type InboxReaction = (typeof INBOX_REACTIONS)[number];

/**
 * A confession sent to someone's personal link (/c/<slug>) — the "inbox".
 *
 * Anonymity rules (same as everywhere else in this app):
 * - A logged-out sender is fully anonymous: the row stores NO identity for
 *   them, only a hash of a random reply token they alone hold, which lets
 *   them (and only them) read/reply to the thread via /c/reply/<token>.
 * - A logged-in sender's user id is stored (sender_user_id) ONLY so the
 *   recipient's block list can filter them out and so abuse can be acted
 *   on — it is never exposed by any API (the inbox API returns a boolean
 *   `senderKnown`, never the id or alias).
 * - The body is safety-screened by lib/safety.ts like all user text.
 */
export const inboxConfessions = pgTable(
  "inbox_confessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipientId: text("recipient_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    senderUserId: text("sender_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** sha256 hex of the anonymous sender's reply token; null if logged-in. */
    replyTokenHash: text("reply_token_hash"),
    /**
     * When the anonymous reply token stops working (30 days after the
     * confession was sent). Null on rows that predate the column — the
     * reply route falls back to createdAt + 30 days for those.
     */
    replyTokenExpiresAt: timestamp("reply_token_expires_at"),
    body: text("body").notNull(),
    reaction: varchar("reaction", { length: 8 }).$type<InboxReaction>(),
    isRead: boolean("is_read").notNull().default(false),
    isFavorite: boolean("is_favorite").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("inbox_confessions_recipient_created_idx").on(
      t.recipientId,
      t.createdAt,
    ),
    index("inbox_confessions_reply_token_idx").on(t.replyTokenHash),
  ],
);

export const INBOX_REPLY_ROLES = ["owner", "sender"] as const;
export type InboxReplyRole = (typeof INBOX_REPLY_ROLES)[number];

/** A reply inside an inbox-confession thread (owner = recipient). */
export const inboxReplies = pgTable(
  "inbox_replies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    confessionId: uuid("confession_id")
      .notNull()
      .references(() => inboxConfessions.id, { onDelete: "cascade" }),
    authorRole: varchar("author_role", { length: 8 })
      .notNull()
      .$type<InboxReplyRole>(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("inbox_replies_confession_idx").on(t.confessionId)],
);

/**
 * Fixed-window rate-limit counters, one row per key (e.g. "post:<userId>").
 * Shared across server instances (the previous limiter was an in-memory
 * Map, which reset on restart and differed per serverless instance).
 * Written atomically via INSERT ... ON CONFLICT in lib/rate-limit.ts.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull().default(0),
    windowStart: timestamp("window_start").notNull().defaultNow(),
  },
  (t) => [index("rate_limits_window_start_idx").on(t.windowStart)],
);

/**
 * Durable moderation audit trail (re-audit 1.7/3.5). One row per admin
 * action, written BEFORE the action is applied — deleting reported
 * content cascade-deletes the report row itself, so the report table
 * cannot be the history. `reportId` is deliberately NOT a foreign key:
 * the audit row must survive the report's deletion. Target references
 * are plain ids for the same reason.
 */
export const moderationActions = pgTable(
  "moderation_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    adminUserId: text("admin_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reportId: uuid("report_id"),
    /** 'dismiss' | 'remove_content' | 'ban_author'. */
    action: varchar("action", { length: 32 }).notNull(),
    /** 'post' | 'message' | null (report had no surviving target). */
    targetType: varchar("target_type", { length: 16 }),
    targetId: uuid("target_id"),
    targetAuthorId: text("target_author_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("moderation_actions_admin_idx").on(t.adminUserId),
    index("moderation_actions_report_idx").on(t.reportId),
    index("moderation_actions_created_idx").on(t.createdAt),
  ],
);

/**
 * Upload ownership records (re-audit 1.8/1.9). Every completed Blob
 * upload gets a row (written by the upload route's onUploadCompleted
 * from the token payload, and lazily at attach time for uploads whose
 * callback never landed). Attaching a URL to a post/story/avatar is
 * only allowed when the row's owner is the attaching user; account
 * deletion deletes every blob listed here, attached or not — which is
 * what finally covers orphaned uploads with random pathnames.
 */
export const uploads = pgTable(
  "uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    url: text("url").notNull().unique(),
    pathname: text("pathname").notNull(),
    /** True once the URL has been attached to a post/story/avatar. */
    attached: boolean("attached").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("uploads_user_idx").on(t.userId),
    index("uploads_url_idx").on(t.url),
  ],
);

/** Feedback submitted from Settings → Feedback. Safety-screened text. */
export const feedback = pgTable(
  "feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 24 }).notNull().default("general"),
    body: text("body").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("feedback_user_idx").on(t.userId)],
);

// ---------------------------------------------------------------------------
// Phase 5A: notes, close friends, highlights, story polls, DMs
// ---------------------------------------------------------------------------

/**
 * A "note": a short (max 60 chars, safety-screened) status line shown
 * above the Chats list for 24 hours. One active note per user — the
 * user_id unique index makes posting a new note replace the old one.
 */
export const notes = pgTable(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 60 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [index("notes_expires_idx").on(t.expiresAt)],
);

/**
 * Close friends: owner keeps a private list (by user id server-side;
 * only aliases are ever exposed). A close-friends story is visible to
 * its author and to the users on the author's list — nobody else.
 */
export const closeFriends = pgTable(
  "close_friends",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    friendId: text("friend_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("close_friends_pair_unique").on(t.ownerId, t.friendId),
    index("close_friends_owner_idx").on(t.ownerId),
    index("close_friends_friend_idx").on(t.friendId),
  ],
);

/**
 * A story highlight: a named, permanent collection of the owner's own
 * stories on their profile. Highlighted stories stay viewable through
 * the highlight after their 24h story expiry (the story rows persist —
 * expiry only removes them from the live stories feed).
 */
export const highlights = pgTable(
  "highlights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 60 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("highlights_user_idx").on(t.userId)],
);

export const highlightStories = pgTable(
  "highlight_stories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    highlightId: uuid("highlight_id")
      .notNull()
      .references(() => highlights.id, { onDelete: "cascade" }),
    storyId: uuid("story_id")
      .notNull()
      .references(() => stories.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    uniqueIndex("highlight_stories_pair_unique").on(t.highlightId, t.storyId),
    index("highlight_stories_highlight_idx").on(t.highlightId),
  ],
);

/** A poll attached to a story (at most one per story). */
export const storyPolls = pgTable(
  "story_polls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storyId: uuid("story_id")
      .notNull()
      .unique()
      .references(() => stories.id, { onDelete: "cascade" }),
    question: varchar("question", { length: 140 }).notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("story_polls_story_idx").on(t.storyId)],
);

export const pollOptions = pgTable(
  "poll_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => storyPolls.id, { onDelete: "cascade" }),
    text: varchar("text", { length: 40 }).notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("poll_options_poll_idx").on(t.pollId)],
);

/** One vote per user per poll (unique index enforces it). */
export const pollVotes = pgTable(
  "poll_votes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pollId: uuid("poll_id")
      .notNull()
      .references(() => storyPolls.id, { onDelete: "cascade" }),
    optionId: uuid("option_id")
      .notNull()
      .references(() => pollOptions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("poll_votes_poll_user_unique").on(t.pollId, t.userId),
    index("poll_votes_poll_idx").on(t.pollId),
  ],
);

export const CONVERSATION_MEMBER_STATUSES = [
  "active",
  "request_pending",
  "declined",
] as const;
export type ConversationMemberStatus =
  (typeof CONVERSATION_MEMBER_STATUSES)[number];

/**
 * A direct-message conversation: 1:1 or a group. Consent-first, modelled
 * on Instagram message requests:
 * - A 1:1 starts with the creator 'active' and the other member
 *   'request_pending'. The requester may send up to 3 messages while
 *   pending; the recipient sees it only under Requests until they
 *   accept (→ both active) or decline (→ 'declined', hidden from both,
 *   and the requester cannot re-request for 7 days — see declined_at).
 * - Group members join 'active' straight away (creating one is limited
 *   to people the creator already has a connection with — see the API).
 */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    isGroup: boolean("is_group").notNull().default(false),
    title: varchar("title", { length: 80 }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("conversations_created_by_idx").on(t.createdBy)],
);

export const conversationMembers = pgTable(
  "conversation_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 })
      .notNull()
      .default("active")
      .$type<ConversationMemberStatus>(),
    /** When this member last opened the conversation (unread maths). */
    lastReadAt: timestamp("last_read_at"),
    /** When this member declined a request (7-day re-request cooldown). */
    declinedAt: timestamp("declined_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conversation_members_pair_unique").on(
      t.conversationId,
      t.userId,
    ),
    index("conversation_members_user_idx").on(t.userId),
    index("conversation_members_conversation_idx").on(t.conversationId),
  ],
);

/** A DM message. Safety-screened like every other user text. */
export const dmMessages = pgTable(
  "dm_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderId: text("sender_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("dm_messages_conversation_idx").on(t.conversationId),
    index("dm_messages_created_idx").on(t.createdAt),
  ],
);
