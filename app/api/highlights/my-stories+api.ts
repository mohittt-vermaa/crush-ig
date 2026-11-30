import { desc, eq } from "drizzle-orm";
import { handleRouteError, requireUser } from "../../../lib/api-helpers";
import { getDb } from "../../../lib/db";
import { stories } from "../../../lib/db/schema";
import { pollViewsForStories, storyToView } from "../../../lib/story-view";

/**
 * GET /api/highlights/my-stories — ALL of my stories, including expired
 * ones (story rows persist past their 24h expiry; expiry only removes
 * them from the live feed). Powers the highlight story picker.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser(request);
    if ("error" in auth) return auth.error;
    const { user } = auth;
    const db = getDb();

    const rows = await db
      .select()
      .from(stories)
      .where(eq(stories.authorId, user.id))
      .orderBy(desc(stories.createdAt))
      .limit(200);

    const pollViews = await pollViewsForStories(db, user.id, rows);
    const now = new Date();
    return Response.json({
      stories: rows.map((s) => ({
        ...storyToView(s, pollViews.get(s.id) ?? null),
        expired: s.expiresAt <= now,
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
