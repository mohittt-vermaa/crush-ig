import { del, list } from "@vercel/blob";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { isAdminEmail } from "../../lib/admin";
import {
  blockedPeerIds,
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import {
  claims,
  follows,
  messages,
  posts,
  profiles,
  stories,
} from "../../lib/db/schema";
import { toFeedItems } from "../../lib/post-view";
import { ensureLinkSlug, withDefaultPrefs } from "../../lib/profile";
import { isBlobMediaUrl } from "../../lib/media-fields";
import { rateLimit } from "../../lib/rate-limit";
import { attachUpload, uploadUrlsForUser } from "../../lib/uploads";
import { assertSafeContent } from "../../lib/safety";
import { validateLinkSlug } from "../../lib/username";
import {
  user as userTable,
  type NotificationPrefs,
} from "../../lib/db/schema";

/**
 * GET /api/my — everything the Chats / Mine / Profile tabs need:
 * my profile alias, my posts (with their claims), claims I made, and my
 * accepted-claim chats with the other person's alias + last message.
 * Aliases only — real names/emails are never returned.
 */
export async function GET(request: Request) {
  try {
    // allowBanned: this route is the ONE place a suspended user can
    // still reach — it shows them their account state (incl. `banned`).
    const auth = await requireUser(request, { allowBanned: true });
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;
    const db = getDb();
    const blocked = await blockedPeerIds(user.id);

    // --- My posts + claims on them ---
    const myPostRows = await db
      .select()
      .from(posts)
      .where(eq(posts.authorId, user.id))
      .orderBy(desc(posts.createdAt));

    const claimsOnMyPosts =
      myPostRows.length === 0
        ? []
        : await db
            .select({ claim: claims, claimantAlias: profiles.alias })
            .from(claims)
            .innerJoin(profiles, eq(profiles.userId, claims.claimantId))
            .where(
              inArray(
                claims.postId,
                myPostRows.map((p) => p.id),
              ),
            )
            .orderBy(desc(claims.createdAt));

    const myFeedItems = await toFeedItems(
      db,
      user.id,
      myPostRows.map((p) => ({
        post: p,
        authorAlias: profile.alias,
        authorAvatarUrl: profile.avatarUrl ?? null,
      })),
    );
    const myFeedById = new Map(myFeedItems.map((f) => [f.id, f]));

    const myPosts = myPostRows.map((p) => ({
      ...(myFeedById.get(p.id) ?? {
        id: p.id,
        targetLabel: p.targetLabel,
        context: p.context,
        category: p.category,
        status: p.status,
        kind: p.kind,
        motion: p.motion,
        gradientKey: p.gradientKey ?? null,
        isReel: p.kind === "reel",
        createdAt: p.createdAt.toISOString(),
        authorAlias: profile.alias,
        authorAvatarUrl: profile.avatarUrl ?? null,
        isMine: true,
        claimCount: 0,
        myClaimStatus: null,
        heartCount: 0,
        heartedByMe: false,
        bookmarkedByMe: false,
        commentCount: 0,
      }),
      claims: claimsOnMyPosts
        .filter((c) => c.claim.postId === p.id)
        .map((c) => ({
          id: c.claim.id,
          postId: c.claim.postId,
          note: c.claim.note,
          status: c.claim.status,
          createdAt: c.claim.createdAt.toISOString(),
          claimantAlias: c.claimantAlias,
          isMine: false,
        })),
    }));

    // --- Claims I made ---
    const myClaimRows = await db
      .select({ claim: claims, post: posts })
      .from(claims)
      .innerJoin(posts, eq(posts.id, claims.postId))
      .where(eq(claims.claimantId, user.id))
      .orderBy(desc(claims.createdAt));

    const myClaims = myClaimRows
      .filter((r) => !blocked.includes(r.post.authorId))
      .map((r) => ({
        id: r.claim.id,
        postId: r.claim.postId,
        note: r.claim.note,
        status: r.claim.status,
        createdAt: r.claim.createdAt.toISOString(),
        claimantAlias: profile.alias,
        isMine: true,
        targetLabel: r.post.targetLabel,
      }));

    // --- Chats: accepted claims where I am author or claimant ---
    const accepted = await db
      .select({ claim: claims, post: posts })
      .from(claims)
      .innerJoin(posts, eq(posts.id, claims.postId))
      .where(
        and(
          eq(claims.status, "accepted"),
          or(eq(claims.claimantId, user.id), eq(posts.authorId, user.id)),
        ),
      )
      .orderBy(desc(claims.updatedAt));

    const chats = [];
    for (const r of accepted) {
      const otherId =
        r.claim.claimantId === user.id ? r.post.authorId : r.claim.claimantId;
      if (blocked.includes(otherId)) continue;
      const [otherProfile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, otherId))
        .limit(1);
      const [last] = await db
        .select()
        .from(messages)
        .where(eq(messages.claimId, r.claim.id))
        .orderBy(desc(messages.createdAt))
        .limit(1);
      chats.push({
        claimId: r.claim.id,
        postId: r.post.id,
        targetLabel: r.post.targetLabel,
        otherAlias: otherProfile?.alias ?? "Unknown alias",
        otherAvatarUrl: otherProfile?.avatarUrl ?? null,
        lastMessage: last?.body ?? null,
        lastMessageAt: last?.createdAt.toISOString() ?? null,
      });
    }

    // --- Follow stats (aliases are public; counts only) ---
    const [followersRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(follows)
      .where(eq(follows.followeeId, user.id));
    const [followingRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(follows)
      .where(eq(follows.followerId, user.id));

    const linkSlug = await ensureLinkSlug(profile);
    return Response.json({
      // Derived server-side from the session email vs ADMIN_EMAILS —
      // the email itself is never part of this (or any) response.
      isAdmin: isAdminEmail(user.email),
      profile: {
        alias: profile.alias,
        bio: profile.bio ?? null,
        avatarUrl: profile.avatarUrl ?? null,
        linkSlug,
        linkEnabled: profile.linkEnabled,
        notificationPrefs: withDefaultPrefs(profile.notificationPrefs),
        banned: profile.banned,
      },
      stats: {
        posts: myPostRows.length,
        followers: followersRow?.count ?? 0,
        following: followingRow?.count ?? 0,
      },
      myPosts,
      myClaims,
      chats,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

const patchSchema = z.object({
  bio: z.string().trim().max(150).nullable().optional(),
  linkSlug: z.string().trim().max(64).optional(),
  avatarUrl: z.string().trim().max(2048).nullable().optional(),
  linkEnabled: z.boolean().optional(),
  notificationPrefs: z
    .object({
      inbox: z.boolean(),
      replies: z.boolean(),
      claims: z.boolean(),
    })
    .optional(),
});

/**
 * PATCH /api/my — update my own profile: bio, username (= personal-link
 * slug), profile picture, personal-link on/off, and notification
 * preferences. Only the fields present are changed.
 * The bio is about YOURSELF only and is safety-screened like all text.
 * An empty/omitted bio (when the field is sent) clears it.
 * Changing the username moves the personal link: the old slug stops
 * resolving the moment the new one is saved.
 * The profile picture must be a photo uploaded to our own Blob store
 * (via /api/media/upload); null removes it.
 */
export async function PATCH(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;

    if (!await rateLimit(`profile:${user.id}`, 30, 60 * 60 * 1000)) {
      return jsonError(429, "Too many edits — try again in a bit.");
    }

    const body = patchSchema.parse(await request.json());
    const patch: Partial<{
      bio: string | null;
      linkSlug: string;
      avatarUrl: string | null;
      linkEnabled: boolean;
      notificationPrefs: NotificationPrefs;
    }> = {};
    if (body.bio !== undefined) {
      const bio = body.bio?.trim() ? body.bio.trim() : null;
      if (bio) assertSafeContent(bio, "Your bio");
      patch.bio = bio;
    }
    if (body.linkSlug !== undefined) {
      const check = validateLinkSlug(body.linkSlug);
      if (!check.ok) return jsonError(400, check.message);
      if (check.slug !== profile.linkSlug) {
        const db = getDb();
        const [taken] = await db
          .select({ id: profiles.id })
          .from(profiles)
          .where(eq(profiles.linkSlug, check.slug))
          .limit(1);
        if (taken) {
          return jsonError(409, "That username is taken — try another.");
        }
        patch.linkSlug = check.slug;
      }
    }
    if (body.avatarUrl !== undefined) {
      if (body.avatarUrl !== null && !isBlobMediaUrl(body.avatarUrl)) {
        return jsonError(
          400,
          "Profile picture must be a photo uploaded to Crush IG.",
        );
      }
      // Upload ownership (re-audit 1.8): a tracked upload that belongs
      // to someone else can't become my profile picture.
      if (
        body.avatarUrl !== null &&
        !(await attachUpload(getDb(), user.id, body.avatarUrl))
      ) {
        return jsonError(400, "That file wasn't uploaded by you.");
      }
      patch.avatarUrl = body.avatarUrl;
    }
    if (body.linkEnabled !== undefined) patch.linkEnabled = body.linkEnabled;
    if (body.notificationPrefs !== undefined) {
      patch.notificationPrefs = body.notificationPrefs;
    }
    if (Object.keys(patch).length === 0) {
      return jsonError(400, "Nothing to update.");
    }

    const db = getDb();
    let updated: typeof profile | undefined;
    try {
      [updated] = await db
        .update(profiles)
        .set(patch)
        .where(eq(profiles.userId, user.id))
        .returning();
    } catch (err) {
      // Lost a race for the username between the check above and the
      // write — the unique constraint is the final word.
      const code =
        (err as { code?: string })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (patch.linkSlug && code === "23505") {
        return jsonError(409, "That username is taken — try another.");
      }
      throw err;
    }

    const saved = updated ?? profile;
    return Response.json({
      profile: {
        alias: saved.alias,
        bio: saved.bio ?? null,
        avatarUrl: saved.avatarUrl ?? null,
        linkSlug: saved.linkSlug ?? (await ensureLinkSlug(saved)),
        linkEnabled: saved.linkEnabled,
        notificationPrefs: withDefaultPrefs(saved.notificationPrefs),
      },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * DELETE /api/my — permanently delete my account. Deleting the user row
 * cascades to the profile, posts, claims, chats, inbox and sessions
 * (see schema FKs), so this is the whole account, gone. The client
 * confirms with a typed DELETE before calling this.
 *
 * The cascade does NOT reach Vercel Blob, so the user's uploaded media
 * (post/story photos and videos, profile picture) is collected from the
 * DB rows first and deleted from Blob afterwards — including a sweep of
 * the legacy `media/<userId>/` prefix, which catches uploads whose post
 * or story was already deleted. Blob failures are logged and never
 * block the account deletion itself.
 */
export async function DELETE(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;

    const db = getDb();

    // Collect every blob URL this account owns before the rows cascade.
    const blobUrls = new Set<string>();
    if (profile.avatarUrl) blobUrls.add(profile.avatarUrl);
    const myPosts = await db
      .select({ mediaUrl: posts.mediaUrl })
      .from(posts)
      .where(eq(posts.authorId, user.id));
    for (const p of myPosts) if (p.mediaUrl) blobUrls.add(p.mediaUrl);
    const myStories = await db
      .select({ mediaUrl: stories.mediaUrl })
      .from(stories)
      .where(eq(stories.authorId, user.id));
    for (const s of myStories) if (s.mediaUrl) blobUrls.add(s.mediaUrl);
    // Upload records (re-audit 1.9): every blob this account ever
    // uploaded — including ones never attached to a post/story, whose
    // random pathnames the DB-row sweep above can't know about.
    for (const url of await uploadUrlsForUser(db, user.id)) {
      blobUrls.add(url);
    }

    await db.delete(userTable).where(eq(userTable.id, user.id));

    if (process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        // Legacy uploads live under media/<userId>/ — sweep that prefix
        // too (newer uploads use random pathnames and are covered by
        // the DB-collected URLs above).
        let cursor: string | undefined;
        do {
          const page = await list({
            prefix: `media/${user.id}/`,
            cursor,
            limit: 1000,
          });
          for (const blob of page.blobs) blobUrls.add(blob.url);
          cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
        if (blobUrls.size > 0) await del([...blobUrls]);
      } catch (err) {
        console.error(
          `Blob cleanup failed for deleted account ${user.id}:`,
          err,
        );
      }
    }

    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
