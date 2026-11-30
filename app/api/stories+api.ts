import { and, desc, eq, gt, notInArray } from "drizzle-orm";
import { z } from "zod";
import {
  blockedPeerIds,
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import { profiles, stories } from "../../lib/db/schema";
import { mediaFields, mediaPairingError } from "../../lib/media-fields";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";
import { storyGradientKeys } from "../../lib/theme";

const createStorySchema = z.object({
  // Text is the story itself for gradient stories, and an optional
  // caption overlay for photo stories — so it may be empty when a
  // photo is attached (checked in the handler).
  text: z.string().trim().max(140).default(""),
  gradientKey: z
    .string()
    .refine((k) => storyGradientKeys.includes(k), "Unknown gradient")
    .default("sunset"),
  // Author-uploaded photo (stories are photo-only — no video stories).
  ...mediaFields,
});

const STORY_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * GET /api/stories — live (unexpired) text stories, grouped by author
 * alias, most recently active author first. Expired stories are never
 * returned. Aliases only.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();
    const blocked = await blockedPeerIds(user.id);

    const conditions = [gt(stories.expiresAt, new Date())];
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

    const groups = new Map<
      string,
      {
        alias: string;
        avatarUrl: string | null;
        isMine: boolean;
        latestAt: string;
        storyIds: string[];
        stories: {
          id: string;
          text: string;
          gradientKey: string;
          mediaUrl: string | null;
          mediaType: string | null;
          createdAt: string;
          expiresAt: string;
        }[];
      }
    >();
    for (const r of rows) {
      let group = groups.get(r.story.authorId);
      if (!group) {
        group = {
          alias: r.authorAlias,
          avatarUrl: r.authorAvatarUrl ?? null,
          isMine: r.story.authorId === user.id,
          latestAt: r.story.createdAt.toISOString(),
          storyIds: [],
          stories: [],
        };
        groups.set(r.story.authorId, group);
      }
      group.storyIds.push(r.story.id);
      group.stories.push({
        id: r.story.id,
        text: r.story.text,
        gradientKey: r.story.gradientKey,
        mediaUrl: r.story.mediaUrl ?? null,
        mediaType: r.story.mediaType ?? null,
        createdAt: r.story.createdAt.toISOString(),
        expiresAt: r.story.expiresAt.toISOString(),
      });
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

    if (!rateLimit(`story:${user.id}`, 10, 60 * 60 * 1000)) {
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

    const now = new Date();
    const db = getDb();
    const [story] = await db
      .insert(stories)
      .values({
        authorId: user.id,
        text: body.text,
        gradientKey: body.gradientKey,
        mediaUrl: body.mediaUrl ?? null,
        mediaType: body.mediaType ?? null,
        expiresAt: new Date(now.getTime() + STORY_TTL_MS),
      })
      .returning();

    return Response.json(
      {
        story: {
          id: story.id,
          text: story.text,
          gradientKey: story.gradientKey,
          mediaUrl: story.mediaUrl ?? null,
          mediaType: story.mediaType ?? null,
          createdAt: story.createdAt.toISOString(),
          expiresAt: story.expiresAt.toISOString(),
          authorAlias: profile.alias,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
