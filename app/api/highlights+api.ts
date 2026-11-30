import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  handleRouteError,
  jsonError,
  requireUser,
} from "../../lib/api-helpers";
import { getDb } from "../../lib/db";
import {
  highlights,
  highlightStories,
  profiles,
  stories,
} from "../../lib/db/schema";
import { rateLimit } from "../../lib/rate-limit";
import { assertSafeContent } from "../../lib/safety";
import {
  closeFriendAuthorIds,
  pollViewsForStories,
  storyToView,
  storyVisibleTo,
} from "../../lib/story-view";

const createHighlightSchema = z.object({
  title: z.string().trim().min(1).max(60),
  storyIds: z.array(z.string().uuid()).min(1).max(50),
});

type Db = ReturnType<typeof getDb>;

/** Serialize one highlight with its (visibility-filtered) stories. */
export async function highlightToView(
  db: Db,
  viewerId: string,
  highlight: typeof highlights.$inferSelect,
) {
  const links = await db
    .select({ story: stories })
    .from(highlightStories)
    .innerJoin(stories, eq(stories.id, highlightStories.storyId))
    .where(eq(highlightStories.highlightId, highlight.id))
    .orderBy(asc(highlightStories.position), asc(stories.createdAt));

  const cfAuthors = new Set(await closeFriendAuthorIds(db, viewerId));
  const visibleStories = links
    .map((l) => l.story)
    .filter((s) => storyVisibleTo(s, viewerId, cfAuthors));
  const pollViews = await pollViewsForStories(db, viewerId, visibleStories);
  const storyViews = visibleStories.map((s) =>
    storyToView(s, pollViews.get(s.id) ?? null),
  );
  const cover = visibleStories[0];
  return {
    id: highlight.id,
    title: highlight.title,
    createdAt: highlight.createdAt.toISOString(),
    coverMediaUrl: cover?.mediaUrl ?? null,
    coverGradientKey: cover?.gradientKey ?? "sunset",
    stories: storyViews,
  };
}

/**
 * GET /api/highlights?alias=<alias> — a profile's highlights (public).
 * Without ?alias it returns my own. Highlighted stories stay viewable
 * here after their 24h expiry; close-friends stories inside a highlight
 * still only reach the author and their close-friends list.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user, profile } = auth;
    const db = getDb();

    const aliasParam = new URL(request.url).searchParams.get("alias");
    let owner = profile;
    if (aliasParam && aliasParam !== profile.alias) {
      const [found] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.alias, aliasParam))
        .limit(1);
      if (!found) return jsonError(404, "That alias doesn't exist.");
      owner = found;
    }

    const rows = await db
      .select()
      .from(highlights)
      .where(eq(highlights.userId, owner.userId))
      .orderBy(desc(highlights.createdAt));

    const views = [];
    for (const h of rows) views.push(await highlightToView(db, user.id, h));

    return Response.json({
      owner: {
        alias: owner.alias,
        avatarUrl: owner.avatarUrl ?? null,
        isMine: owner.userId === user.id,
      },
      highlights: views,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * POST /api/highlights {title, storyIds} — create a highlight from my
 * own stories (including expired ones — the rows persist). Title is
 * safety-screened; every story must belong to me.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;

    if (!(await rateLimit(`highlight:${user.id}`, 20, 60 * 60 * 1000))) {
      return jsonError(429, "You're creating highlights too fast — try again in a bit.");
    }

    const body = createHighlightSchema.parse(await request.json());
    assertSafeContent(body.title, "Highlight title");

    const db = getDb();
    const uniqueIds = [...new Set(body.storyIds)];
    const owned = await db
      .select({ id: stories.id })
      .from(stories)
      .where(
        and(eq(stories.authorId, user.id), inArray(stories.id, uniqueIds)),
      );
    if (owned.length !== uniqueIds.length) {
      return jsonError(400, "You can only highlight your own stories.");
    }

    const highlight = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(highlights)
        .values({ userId: user.id, title: body.title })
        .returning();
      await tx.insert(highlightStories).values(
        uniqueIds.map((storyId, i) => ({
          highlightId: created.id,
          storyId,
          position: i,
        })),
      );
      return created;
    });

    return Response.json(
      { highlight: await highlightToView(db, user.id, highlight) },
      { status: 201 },
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
