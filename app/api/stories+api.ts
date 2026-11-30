import { del } from "@vercel/blob";
import { and, desc, eq, gt, inArray, notInArray, or } from "drizzle-orm";
import { z } from "zod";
import {
  blockedPeerIds,
  handleRouteError,
  isUuid,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import {
  closeFriends,
  pollOptions,
  profiles,
  STORY_AUDIENCES,
  stories,
  storyPolls,
} from "../../lib/db/schema";
import { mediaFields, mediaPairingError } from "../../lib/media-fields";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";
import { attachUpload } from "../../lib/uploads";
import {
  closeFriendAuthorIds,
  pollViewsForStories,
  storyToView,
} from "../../lib/story-view";
import { storyGradientKeys } from "../../lib/theme";

const pollSchema = z.object({
  question: z.string().trim().min(1).max(140),
  options: z.array(z.string().trim().min(1).max(40)).min(2).max(4),
});

const createStorySchema = z.object({
  // Text is the story itself for gradient stories, and an optional
  // caption overlay for photo stories — so it may be empty when a
  // photo is attached (checked in the handler).
  text: z.string().trim().max(140).default(""),
  gradientKey: z
    .string()
    .refine((k) => storyGradientKeys.includes(k), "Unknown gradient")
    .default("sunset"),
  // 'everyone' (default) or 'close_friends' — see stories.audience.
  audience: z.enum(STORY_AUDIENCES).default("everyone"),
  // Optional poll attached to the story (question + 2–4 options).
  poll: pollSchema.optional(),
  // Author-uploaded photo (stories are photo-only — no video stories).
  ...mediaFields,
});

const STORY_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * GET /api/stories — live (unexpired) stories, grouped by author alias,
 * most recently active author first. Expired stories are never
 * returned. Close-friends stories are only included for their author
 * and the author's close-friends list. Aliases only.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();
    const blocked = await blockedPeerIds(user.id);
    const cfAuthors = new Set(await closeFriendAuthorIds(db, user.id));

    // Audience eligibility lives in SQL (re-audit 3.1): 'everyone'
    // stories, my own stories, and close-friends stories by authors
    // who put ME on their close-friends list. Filtering after the
    // LIMIT (the old JS pass) let private stories crowd out stories
    // the viewer was entitled to see.
    const audienceCondition =
      cfAuthors.size > 0
        ? or(
            eq(stories.audience, "everyone"),
            eq(stories.authorId, user.id),
            and(
              eq(stories.audience, "close_friends"),
              inArray(stories.authorId, [...cfAuthors]),
            ),
          )
        : or(
            eq(stories.audience, "everyone"),
            eq(stories.authorId, user.id),
          );

    const conditions = [gt(stories.expiresAt, new Date()), audienceCondition];
    if (blocked.length) {
      conditions.push(notInArray(stories.authorId, blocked));
    }

    const rows = await db
      .select({
        story: stories,
        authorAlias: profiles.alias,
        authorAvatarUrl: profiles.avatarUrl,
      })
      .from(stories)
      .innerJoin(profiles, eq(profiles.userId, stories.authorId))
      .where(and(...conditions))
      .orderBy(desc(stories.createdAt))
      .limit(200);

    const visible = rows;
    const pollViews = await pollViewsForStories(
      db,
      user.id,
      visible.map((r) => r.story),
    );

    const groups = new Map<
      string,
      {
        alias: string;
        avatarUrl: string | null;
        isMine: boolean;
        hasCloseFriends: boolean;
        latestAt: string;
        storyIds: string[];
        stories: ReturnType<typeof storyToView>[];
      }
    >();
    for (const r of visible) {
      let group = groups.get(r.story.authorId);
      if (!group) {
        group = {
          alias: r.authorAlias,
          avatarUrl: r.authorAvatarUrl ?? null,
          isMine: r.story.authorId === user.id,
          hasCloseFriends: false,
          latestAt: r.story.createdAt.toISOString(),
          storyIds: [],
          stories: [],
        };
        groups.set(r.story.authorId, group);
      }
      if (r.story.audience === "close_friends") group.hasCloseFriends = true;
      group.storyIds.push(r.story.id);
      group.stories.push(
        storyToView(r.story, pollViews.get(r.story.id) ?? null),
      );
    }
    // Stories inside a group play oldest → newest.
    for (const g of groups.values()) g.stories.reverse();

    return Response.json({ groups: [...groups.values()] });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * POST /api/stories — post a story: a gradient text card, or the
 * author's own photo with an optional caption. Safety-screened,
 * rate-limited, expires automatically after 24 hours.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;

    if (!await rateLimit(`story:${user.id}`, 10, 60 * 60 * 1000)) {
      return jsonError(429, "You're posting stories too fast — try again in a bit.");
    }

    const body = createStorySchema.parse(await request.json());
    const pairingError = mediaPairingError(body);
    if (pairingError) return jsonError(400, pairingError);
    if (body.mediaType && body.mediaType !== "image") {
      return jsonError(400, "Stories can only carry a photo, not a video.");
    }
    if (!body.mediaUrl && body.text.length < 1) {
      return jsonError(400, "Write something, or add a photo.");
    }
    if (body.text) assertSafeContent(body.text, "Your story");
    if (body.poll) {
      assertSafeContent(body.poll.question, "Poll question");
      for (const option of body.poll.options) {
        assertSafeContent(option, "Poll option");
      }
      if (new Set(body.poll.options).size !== body.poll.options.length) {
        return jsonError(400, "Poll options must be different from each other.");
      }
    }

    const db = getDb();
    // Upload ownership (re-audit 1.8): a tracked upload that belongs
    // to someone else can't be attached to my story.
    if (body.mediaUrl && !(await attachUpload(db, user.id, body.mediaUrl))) {
      return jsonError(400, "That file wasn't uploaded by you.");
    }
    if (body.audience === "close_friends") {
      const [cf] = await db
        .select({ id: closeFriends.id })
        .from(closeFriends)
        .where(eq(closeFriends.ownerId, user.id))
        .limit(1);
      if (!cf) {
        return jsonError(
          400,
          "Add at least one close friend before posting a close-friends story.",
        );
      }
    }

    const now = new Date();
    const story = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(stories)
        .values({
          authorId: user.id,
          text: body.text,
          gradientKey: body.gradientKey,
          audience: body.audience,
          mediaUrl: body.mediaUrl ?? null,
          mediaType: body.mediaType ?? null,
          expiresAt: new Date(now.getTime() + STORY_TTL_MS),
        })
        .returning();
      if (body.poll) {
        const [poll] = await tx
          .insert(storyPolls)
          .values({ storyId: created.id, question: body.poll.question })
          .returning();
        await tx.insert(pollOptions).values(
          body.poll.options.map((text, i) => ({
            pollId: poll.id,
            text,
            position: i,
          })),
        );
      }
      return created;
    });

    const pollViews = await pollViewsForStories(db, user.id, [story]);
    return Response.json(
      {
        story: {
          ...storyToView(story, pollViews.get(story.id) ?? null),
          authorAlias: profile.alias,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * DELETE /api/stories?id=<uuid> — delete one of my own stories right
 * away (instead of waiting for the 24h expiry). Author-only; the
 * story's uploaded photo is removed from Blob storage too.
 */
export async function DELETE(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    const id = new URL(request.url).searchParams.get("id") ?? "";
    if (!isUuid(id)) return jsonError(400, "Invalid story id.");

    const db = getDb();
    const [story] = await db
      .select()
      .from(stories)
      .where(eq(stories.id, id))
      .limit(1);
    if (!story) return jsonError(404, "That story no longer exists.");
    if (story.authorId !== user.id) {
      return jsonError(403, "You can only delete your own stories.");
    }

    await db.delete(stories).where(eq(stories.id, id));

    // Best-effort media cleanup — the row is already gone, so a failed
    // blob delete must not fail the request.
    if (story.mediaUrl && process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        await del(story.mediaUrl);
      } catch (err) {
        console.error("Failed to delete story media from Blob:", err);
      }
    }

    return Response.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
